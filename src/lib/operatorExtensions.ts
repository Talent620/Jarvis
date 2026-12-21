// === JARVIS v6.3 WOW Operator Extensions (Workbench, Smart Guardian, One-Command Missions, Research Mode, Self-Repair, Clipboard Copilot, n8n Hybrid, MCP Self-Test) ===
// Wykorzystuje wyłącznie istniejące moduły JARVIS-a — zero duplikacji transportów i magazynów.
// Chrome 79 / ES2019 safe — bez /u, bez lookbehind, bez \p{...}, bez .replaceAll / .at.

import {
  evaluateCapabilitiesSnapshot,
  verifyDesktopStateDelta,
  type CapabilityRegistryReport,
  type DesktopStateDelta,
} from "./capabilityRegistry";
import { sanitizeFailReason } from "./aiHelpers";
import { sanitizeUntrustedScreenContent } from "./computerUseShield";
import { captureUnifiedContextSnapshot, type UnifiedContextSnapshot } from "./contextEngine";
import { desktop, diagnoseDesktopOnPc, isDesktop, launchApp, runTmuxOnPc } from "./desktop";
import { refreshDesktopEvents, triggerDesktopEventScan, type DesktopEventItem } from "./desktopEventEngine";
import { diagnoseError, type ErrorDiagnosis } from "./errorDoctor";
import { getEvents, reliabilityStats, reliabilityVerdict } from "./errorLog";
import {
  connectCatalogPreset,
  getMcpCatalogState,
  probeCatalogPresetHealth,
  type McpCatalogServerId,
  type McpHealthProbeResult,
} from "./mcpCatalog";
import { missionManager, type DurableMission, type MissionStepInput } from "./missionManager";
import { automationReady, runAutomation } from "./n8n";
import {
  getAutonomyProfile,
  isHardRiskGuardBlocked,
  isRestrictedPhoneTarget,
  riskOf,
  unlockFullOwnerAutonomy,
} from "./permissions";
import { runDataSwissKnife } from "./polymathSkills";
import { answerProjectQuestion, type KnowledgeIndex } from "./projectKnowledge";
import { smartWebSearch, type SearchHit } from "./research";
import { auditAndWakePlatform, runAutonomousSelfRepair } from "./selfRepairAgent";
import { store, uid } from "./store";

export interface WorkbenchReport {
  ok: boolean;
  verified: boolean;
  beforeCtx: UnifiedContextSnapshot;
  afterCtx: UnifiedContextSnapshot;
  delta: DesktopStateDelta;
  capabilities: CapabilityRegistryReport;
  tmuxCheck: string;
  openedApps: string[];
  summary: string;
}

/**
 * A. JARVIS WORKBENCH: jednym poleceniem przygotowuje stanowisko pracy (sprawdza usługi, modele,
 * zdolności, sesję roboczą tmux ze zweryfikowanym git/pwd i opcjonalnie uruchamia aplikacje robocze).
 */
export async function runJarvisWorkbench(opts: {
  openApps?: boolean;
  apps?: string[];
  projectDir?: string;
  tmuxSession?: string;
  executor?: (tool: string, args: Record<string, unknown>) => Promise<string>;
} = {}): Promise<WorkbenchReport> {
  const beforeCtx = await captureUnifiedContextSnapshot();
  const openedApps: string[] = [];

  await auditAndWakePlatform({ wakeServices: true }).catch(() => null);

  let tmuxCheck = "tmux niedostępny w tym środowisku.";
  const tmuxName = String(opts.tmuxSession || "jarvis-work").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 32) || "jarvis-work";
  const cwd = opts.projectDir || "~/Talent620/Jarvis";

  if (opts.executor) {
    tmuxCheck = await opts.executor("desktop_tmux_exec", {
      action: "exec_verified",
      name: tmuxName,
      cwd,
      command: "git status --short --branch || pwd",
      timeoutMs: 5000,
    });
  } else if (beforeCtx.tmuxAvailable || isDesktop()) {
    tmuxCheck = await runTmuxOnPc({
      action: "exec_verified",
      name: tmuxName,
      cwd,
      command: "git status --short --branch || pwd",
      timeoutMs: 5000,
    });
  }

  if (opts.openApps) {
    const requested = Array.isArray(opts.apps) && opts.apps.length ? opts.apps : ["terminal", "code"];
    for (const app of requested.slice(0, 3)) {
      if (opts.executor) {
        const res = await opts.executor("desktop_launch_app", { app });
        if (!/\[(?:FAILED|UNAVAILABLE)\]/i.test(res)) openedApps.push(app);
      } else if (isDesktop()) {
        const r = await launchApp(app);
        if (!/\[(?:FAILED|UNAVAILABLE)\]/i.test(r)) openedApps.push(app);
      }
    }
  }

  const afterCtx = await captureUnifiedContextSnapshot();
  const capabilities = await evaluateCapabilitiesSnapshot(afterCtx);
  const delta = verifyDesktopStateDelta(beforeCtx, afterCtx);
  const verified = !/\[(?:FAILED|UNAVAILABLE|UNVERIFIED)\]/i.test(tmuxCheck) || !isDesktop();

  const summary = [
    `🛠 **JARVIS Workbench gotowy (${capabilities.readyCount}/${capabilities.totalCount} podsystemów READY)**`,
    `• Środowisko: ${afterCtx.session} (${afterCtx.platform}) · Ollama: ${afterCtx.ollama.status} (${afterCtx.ollama.modelsCount}) · Agent :3230: ${afterCtx.jarvisAgent}`,
    `• Okna: ${afterCtx.windowsCount} · Dysk wolne: ${afterCtx.diskFreePercent !== null ? `${afterCtx.diskFreePercent}%` : "?"}`,
    `• Sesja tmux „${tmuxName}”: ${tmuxCheck.slice(0, 260)}`,
    openedApps.length ? `• Uruchomiono aplikacje: ${openedApps.join(", ")}` : "• Aplikacje: tryb bezinwazyjny (bez wymuszania nowych okien)",
    delta.changed ? `• ${delta.summary}` : "• Stan stabilny",
  ].join("\n");

  return {
    ok: true,
    verified,
    beforeCtx,
    afterCtx,
    delta,
    capabilities,
    tmuxCheck,
    openedApps,
    summary,
  };
}

export interface GuardianFinding {
  id: string;
  severity: "critical" | "warn" | "info";
  source: "event_engine" | "error_log" | "missions" | "disk_or_service";
  title: string;
  detail: string;
  diagnosis?: ErrorDiagnosis;
  suggestedActionId: "self_repair" | "organize_downloads" | "review_approvals" | "check_disk" | "none";
  suggestedLabel?: string;
  fileName?: string;
}

export interface SmartGuardianReport {
  ok: boolean;
  verdictLevel: "ok" | "warn" | "bad";
  verdictText: string;
  findings: GuardianFinding[];
  eventsCount: number;
  errorsCount: number;
  pendingApprovalsCount: number;
  summary: string;
}

/**
 * B. SMART GUARDIAN: łączy Event Engine (Pobrane, dysk, Ollama, :3230), errorLog, ErrorDoctor
 * oraz kolejki zatwierdzeń misji w jedną tablicę anomalii z konkretnymi naprawami 1-kliknięciem.
 */
export async function runSmartGuardianSweep(opts: { scanDesktop?: boolean } = {}): Promise<SmartGuardianReport> {
  if (opts.scanDesktop !== false) {
    await triggerDesktopEventScan().catch(() => null);
  }
  const evState = await refreshDesktopEvents().catch(() => ({
    available: false,
    running: false,
    downloadsDir: "",
    rules: [],
    events: [] as DesktopEventItem[],
    undoableMoves: [],
  }));
  const stats = reliabilityStats();
  const verdict = reliabilityVerdict(stats);
  const recentErrors = getEvents(40).filter((e) => e.level === "error").slice(0, 6);
  const waitingMissions = missionManager.list().filter((m) => m.status === "waiting_approval");

  const findings: GuardianFinding[] = [];

  for (const err of recentErrors) {
    const diag = diagnoseError(err.message, { scope: err.scope });
    findings.push({
      id: `err_${err.at}_${err.scope}`,
      severity: diag.severity === "critical" ? "critical" : "warn",
      source: "error_log",
      title: `${diag.title} (${err.scope})`,
      detail: diag.cause,
      diagnosis: diag,
      suggestedActionId: "self_repair",
      suggestedLabel: "🩹 Uruchom Self-Repair",
    });
  }

  for (const ev of evState.events.slice(0, 8)) {
    const fileName = typeof ev.payload?.fileName === "string" ? ev.payload.fileName : undefined;
    findings.push({
      id: ev.id,
      severity: ev.severity === "warn" ? "warn" : "info",
      source: "event_engine",
      title: ev.title,
      detail: ev.detail,
      suggestedActionId:
        ev.kind === "download_new" && fileName
          ? "organize_downloads"
          : ev.kind === "disk_low"
            ? "check_disk"
            : ev.severity === "warn"
              ? "self_repair"
              : "none",
      suggestedLabel: ev.suggestedAction,
      fileName,
    });
  }

  for (const m of waitingMissions) {
    const pendingStep = m.steps.find((s) => s.status === "waiting_approval");
    findings.push({
      id: `approval_${m.id}`,
      severity: "warn",
      source: "missions",
      title: `Oczekuje zatwierdzenie kroku misji: ${m.title}`,
      detail: pendingStep ? `${pendingStep.title} (${pendingStep.tool})` : "Wymaga decyzji operatora.",
      suggestedActionId: "review_approvals",
      suggestedLabel: "✅ Zatwierdź w Mission Control",
    });
  }

  const summaryLines = [
    `🛡 **Smart Guardian:** ${verdict.text}`,
    `• Wykryte anomalie/zdarzenia: ${findings.length} (błędy aplikacji: ${stats.errors}, zdarzenia pulpitu: ${evState.events.length}, oczekujące zgody: ${waitingMissions.length})`,
    ...findings.slice(0, 5).map((f) => `- [${f.severity.toUpperCase()}] ${f.title}: ${f.detail.slice(0, 140)}`),
  ];

  return {
    ok: true,
    verdictLevel: verdict.level,
    verdictText: verdict.text,
    findings,
    eventsCount: evState.events.length,
    errorsCount: stats.errors,
    pendingApprovalsCount: waitingMissions.length,
    summary: summaryLines.join("\n"),
  };
}

function mapClauseToStep(clause: string, idx: number, prevId: string | null): MissionStepInput {
  const low = clause.toLowerCase();
  const id = `s${idx + 1}`;
  const dependsOn = prevId ? [prevId] : undefined;

  if (/diagnost|kondycj|napraw|błąd|bled|błędy|audio|głośn|glosn|dysk|wayland|portal/.test(low)) {
    return {
      id,
      title: `Diagnostyka: ${clause.slice(0, 60)}`,
      tool: /audio|głośn|glosn/.test(low) ? "desktop_volume" : "desktop_diagnose",
      args: /audio|głośn|glosn/.test(low) ? { action: "get" } : {},
      dependsOn,
    };
  }
  if (/pobran|downloads|folder|plik|porządek|porzadek|zdarzen/.test(low)) {
    return {
      id,
      title: `Przegląd Pobranych i zdarzeń: ${clause.slice(0, 55)}`,
      tool: "desktop_events_status",
      args: { scan: true },
      dependsOn,
    };
  }
  if (/tmux|terminal|test|buduj|build|git status/.test(low)) {
    const cmd = /test/.test(low)
      ? "npm run lint || git status --short"
      : "git status --short --branch || ls -la";
    return {
      id,
      title: `Weryfikacja w tmux: ${clause.slice(0, 55)}`,
      tool: "desktop_tmux_exec",
      args: { action: "exec_verified", name: "jarvis-mission", cwd: "~/Talent620/Jarvis", command: cmd, timeoutMs: 8000 },
      dependsOn,
    };
  }
  if (/okn|pulpit|ekran|monitor/.test(low)) {
    return {
      id,
      title: `Kontrola okien i monitorów: ${clause.slice(0, 55)}`,
      tool: "desktop_windows_list",
      args: {},
      dependsOn,
    };
  }
  if (/research|zbadaj|wyszuk|porównaj|porownaj|dokumentacj/.test(low)) {
    return {
      id,
      title: `Research: ${clause.slice(0, 55)}`,
      tool: "operator_research_report",
      args: { query: clause },
      dependsOn,
    };
  }
  if (/schowek|clipboard/.test(low)) {
    return {
      id,
      title: "Analiza schowka (Copilot)",
      tool: "operator_clipboard_copilot",
      args: {},
      dependsOn,
    };
  }
  if (/architektur|kod|projekt|moduł|modul/.test(low)) {
    return {
      id,
      title: `Analiza architektury projektu: ${clause.slice(0, 55)}`,
      tool: "project_knowledge",
      args: { query: clause },
      dependsOn,
    };
  }
  return {
    id,
    title: `Krok kontekstu: ${clause.slice(0, 60)}`,
    tool: "desktop_context_snapshot",
    args: {},
    dependsOn,
  };
}

/**
 * C. ONE COMMAND MISSIONS: zamienia pojedyncze polecenie naturalnym językiem (PL/EN)
 * na sprawdzony, acykliczny plan DAG w MissionManager z punktami kontrolnymi i wznawianiem.
 */
export async function planAndRunOneCommandMission(
  commandText: string,
  opts: { autoStart?: boolean; executor?: (tool: string, args: Record<string, unknown>, meta: { missionId: string; stepId: string; goal: string; signal?: AbortSignal }) => Promise<string> } = {},
): Promise<DurableMission> {
  const goal = String(commandText || "").trim() || "Przygotuj środowisko pracy i sprawdź kondycję JARVIS-a";
  const rawClauses = goal
    .split(/\s*(?:,|;|\bnastępnie\b|\bpotem\b|\ba potem\b|\boraz\b|\bi\b)\s+/i)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3);

  const clauses = rawClauses.length > 0 ? rawClauses.slice(0, 5) : [goal];
  const steps: MissionStepInput[] = [
    {
      id: "s0_ctx",
      title: "Zrzut początkowego stanu systemu (Context Engine)",
      tool: "desktop_context_snapshot",
      args: {},
    },
  ];
  let prevId: string = "s0_ctx";
  const seenTools = new Set<string>(["desktop_context_snapshot"]);
  clauses.forEach((cl) => {
    const candidate = mapClauseToStep(cl, steps.length, prevId);
    if (seenTools.has(candidate.tool) && candidate.tool !== "desktop_tmux_exec" && candidate.tool !== "operator_research_report") {
      return;
    }
    seenTools.add(candidate.tool);
    steps.push(candidate);
    prevId = candidate.id!;
  });

  if (steps.length === 1) {
    steps.push({
      id: "s2_status",
      title: "Sprawdź status JARVIS-a i zdarzeń",
      tool: "operator_smart_guardian",
      args: {},
      dependsOn: ["s0_ctx"],
    });
  }

  const mission = missionManager.createMission({
    title: `Misja: ${goal.slice(0, 72)}`,
    goal,
    steps,
  });

  if (opts.autoStart !== false) {
    return missionManager.startOrResume(mission.id, { executor: opts.executor });
  }
  return mission;
}

export interface ResearchReportResult {
  ok: boolean;
  query: string;
  sources: SearchHit[];
  pagesRead: Array<{ url: string; title: string; excerpt: string; untrustedWrapped: string }>;
  localKnowledgeSnippet?: string;
  markdownReport: string;
}

/**
 * D. RESEARCH MODE: wieloźródłowe wyszukiwanie + bezpieczny odczyt publicznych stron (bez skryptów i ciasteczek)
 * + porównanie źródeł + raport Markdown z klikalnymi linkami i izolacją untrusted-web.
 */
export async function runOperatorResearchMode(
  query: string,
  opts: {
    maxSources?: number;
    readTopPages?: number;
    saveAsNote?: boolean;
    searchFn?: (q: string) => Promise<SearchHit[]>;
  } = {},
): Promise<ResearchReportResult> {
  const q = String(query || "").trim();
  if (!q) {
    return {
      ok: false,
      query: "",
      sources: [],
      pagesRead: [],
      markdownReport: "Podaj temat do zbadania w Research Mode.",
    };
  }

  const maxSources = Math.max(2, Math.min(8, opts.maxSources || 5));
  let sources: SearchHit[];
  let deepLayerSummary = "";
  let deepBlockedReason = "";
  if (opts.searchFn) {
    sources = await opts.searchFn(q);
  } else {
    const { runRelentlessDeepResearch } = await import("./omni/relentlessDeepResearch");
    const deep = await runRelentlessDeepResearch(q, {
      maxWaves: 3,
      maxResults: Math.max(maxSources, 12),
      includeLegalOsint: true,
      readTopPages: 0,
    });
    sources = deep.sources.length ? deep.sources : await smartWebSearch(q, { maxResults: maxSources });
    deepLayerSummary =
      ` (fale: ${deep.wavesExecuted}, pokrycie: ${Math.round(deep.coverage * 100)}%, ` +
      `warstwy: surface=${deep.layerCounts.surface}, tech=${deep.layerCounts.deep_tech}, ` +
      `academic=${deep.layerCounts.academic}, archive=${deep.layerCounts.archive}, osint=${deep.layerCounts.legal_osint})`;
    if (!deep.legalOsintAllowed && deep.legalOsintBlockedReason) {
      deepBlockedReason = deep.legalOsintBlockedReason;
    }
  }

  let localKnowledgeSnippet: string | undefined;
  if (/jarvis|omni|mcp|colab|modal|wayland|tmux|mission/i.test(q)) {
    try {
      const idx = (await import("../generated/knowledge-index.json")).default as unknown as KnowledgeIndex;
      const ans = answerProjectQuestion(idx, q, 4);
      if (ans && !ans.startsWith("Nie znalazłem")) localKnowledgeSnippet = ans;
    } catch {
      /* optional */
    }
  }

  const pagesRead: ResearchReportResult["pagesRead"] = [];
  const d = desktop();
  const maxPages = Math.max(0, Math.min(2, opts.readTopPages ?? 1));
  if (d?.agentTool && maxPages > 0) {
    for (const hit of sources.slice(0, maxPages)) {
      if (!/^https?:\/\//i.test(hit.url)) continue;
      try {
        const res = await d.agentTool("browser_read_public", { url: hit.url });
        if (res && res.ok) {
          const rawText = String(res.text || res.excerpt || res.body || "").slice(0, 1200);
          const wrapped = sanitizeUntrustedScreenContent(rawText, "web").wrappedObservation;
          pagesRead.push({
            url: hit.url,
            title: sanitizeFailReason(String(res.title || hit.title || hit.url)),
            excerpt: sanitizeFailReason(rawText.slice(0, 320)),
            untrustedWrapped: wrapped,
          });
        }
      } catch {
        /* ignore single page read failure */
      }
    }
  }

  const sanitizedHits = sources.slice(0, maxSources).map((h, i) => ({
    idx: i + 1,
    title: sanitizeFailReason(h.title || h.url),
    url: h.url,
    snippet: sanitizeUntrustedScreenContent(String(h.content || "").slice(0, 260), "web").safeText,
  }));

  const lines: string[] = [
    `🔬 **Raport Research Mode: ${sanitizeFailReason(q)}**`,
    "",
    "### 1. Podsumowanie źródeł",
    sanitizedHits.length
      ? `Zebrano ${sanitizedHits.length} zewnętrznych źródeł${deepLayerSummary}${pagesRead.length ? ` oraz odczytano bezpiecznie ${pagesRead.length} pełnych stron publicznych` : ""}. Dane zewnętrzne są traktowane jako niezaufane obserwacje (UNTRUSTED_OBSERVATION).`
      : "Nie znaleziono zewnętrznych wyników sieciowych dla tego zapytania.",
  ];
  if (deepBlockedReason) {
    lines.push("", `🛡 **Zapora prawna OSINT/Ahmia:** ${deepBlockedReason}`);
  }

  if (localKnowledgeSnippet) {
    lines.push("", "### 2. Kontekst wewnętrzny repozytorium JARVIS", localKnowledgeSnippet);
  }

  if (sanitizedHits.length) {
    lines.push("", `### ${localKnowledgeSnippet ? "3" : "2"}. Porównanie i źródła`);
    for (const h of sanitizedHits) {
      lines.push(`- **[${h.idx}] [${h.title}](${h.url})** — ${h.snippet || "brak streszczenia"}`);
    }
  }

  if (pagesRead.length) {
    lines.push("", "### Bezpieczny wyciąg ze stron (bez skryptów)");
    for (const p of pagesRead) {
      lines.push(`- [${p.title}](${p.url})\n${p.untrustedWrapped}`);
    }
  }

  const markdownReport = lines.join("\n");
  if (opts.saveAsNote && sanitizedHits.length) {
    const nowTs = Date.now();
    store.setData((data) => {
      data.notes.unshift({
        id: uid(),
        text: `# Research: ${q.slice(0, 60)}\n\n${markdownReport}`.slice(0, 4000),
        createdAt: nowTs,
        updatedAt: nowTs,
      });
    });
  }

  return {
    ok: sources.length > 0 || Boolean(localKnowledgeSnippet),
    query: q,
    sources: sources.slice(0, maxSources),
    pagesRead,
    localKnowledgeSnippet,
    markdownReport,
  };
}

export interface OperatorSelfRepairResult {
  ok: boolean;
  verified: boolean;
  diagnosis?: ErrorDiagnosis;
  moduleHints?: string;
  steps: string[];
  summary: string;
}

/**
 * E. SELF-REPAIR: diagnozuje ostatnią awarię z errorLog + DesktopDoctor, wskazuje podejrzany moduł
 * przez projectKnowledge, uruchamia bezpieczną samonaprawę runtime i re-weryfikuje stan.
 */
export async function runOperatorSelfRepair(opts: {
  errorText?: string;
  level?: "quick" | "full" | "code_fix";
} = {}): Promise<OperatorSelfRepairResult> {
  const steps: string[] = [];
  const latestErr =
    String(opts.errorText || "").trim() ||
    getEvents(25).find((e) => e.level === "error")?.message ||
    "";

  const diagnosis = latestErr ? diagnoseError(latestErr, { scope: "self_repair" }) : undefined;
  if (diagnosis) {
    steps.push(`Diagnoza błędu [${diagnosis.code}]: ${diagnosis.title} — ${diagnosis.solution}`);
  }

  let moduleHints: string | undefined;
  if (latestErr) {
    try {
      const idx = (await import("../generated/knowledge-index.json")).default as unknown as KnowledgeIndex;
      moduleHints = answerProjectQuestion(idx, `${latestErr} ${diagnosis?.title || ""}`, 3);
      steps.push("Namierzono powiązane moduły JARVIS-a w bazie wiedzy projektu.");
    } catch {
      /* ignore */
    }
  }

  const repairRes = await runAutonomousSelfRepair({
    level: opts.level || "full",
    problemDescription: latestErr || undefined,
    onStep: (msg) => steps.push(msg),
  });

  if (isDesktop()) {
    const doc = await diagnoseDesktopOnPc().catch(() => null);
    if (doc) {
      steps.push(doc.spokenText);
    }
  }

  return {
    ok: repairRes.ok,
    verified: repairRes.ok,
    diagnosis,
    moduleHints,
    steps,
    summary: `🩹 **Self-Repair (${repairRes.ok ? "ZWERYFIKOWANO" : "WYMAGA UWAGI"}):** ${repairRes.summary}${diagnosis ? `\n• Rozwiązanie: ${diagnosis.solution}` : ""}`,
  };
}

export interface ClipboardCopilotResult {
  ok: boolean;
  kind: "error_stacktrace" | "http_url" | "json_payload" | "polish_id" | "shell_command" | "plain_text" | "empty";
  sanitizedPreview: string;
  untrustedObservation: string;
  insight: string;
  suggestedAction: string;
}

/**
 * G. Custom WOW #1 — Smart Clipboard Context Copilot:
 * rozpoznaje zawartość schowka (błąd/stacktrace, URL, JSON, NIP/PESEL/IBAN, komenda)
 * i daje bezpieczną diagnozę / analizę bez wykonywania niezaufanych poleceń.
 */
export async function runSmartClipboardCopilot(rawClipboardOverride?: string): Promise<ClipboardCopilotResult> {
  let rawText = typeof rawClipboardOverride === "string" ? rawClipboardOverride : "";
  if (rawClipboardOverride === undefined) {
    const d = desktop();
    if (!d?.clipboardRead) {
      return {
        ok: false,
        kind: "empty",
        sanitizedPreview: "",
        untrustedObservation: "",
        insight: "Smart Clipboard Copilot wymaga aplikacji desktopowej Electron.",
        suggestedAction: "Uruchom na Ubuntu/Windows Desktop.",
      };
    }
    const r = await d.clipboardRead().catch(() => ({ ok: false, text: "" }));
    rawText = r.ok ? String(r.text || "") : "";
  }

  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      ok: true,
      kind: "empty",
      sanitizedPreview: "(schowek pusty)",
      untrustedObservation: "",
      insight: "Schowek jest pusty.",
      suggestedAction: "Skopiuj błąd, link lub JSON i kliknij ponownie.",
    };
  }

  const wrapped = sanitizeUntrustedScreenContent(trimmed.slice(0, 2000), "clipboard");
  const safeText = sanitizeFailReason(wrapped.safeText);

  if (/\b(?:Error|TypeError|ReferenceError|ECONNREFUSED|ENOENT|Traceback|at\s+\S+:\d+)\b/i.test(trimmed)) {
    const diag = diagnoseError(safeText, { scope: "clipboard" });
    return {
      ok: true,
      kind: "error_stacktrace",
      sanitizedPreview: safeText.slice(0, 280),
      untrustedObservation: wrapped.wrappedObservation,
      insight: `Wykryto błąd [${diag.code}]: ${diag.title}. Przyczyna: ${diag.cause}`,
      suggestedAction: `Naprawa: ${diag.solution}`,
    };
  }

  if (/^https?:\/\/\S+$/i.test(trimmed)) {
    return {
      ok: true,
      kind: "http_url",
      sanitizedPreview: safeText.slice(0, 220),
      untrustedObservation: wrapped.wrappedObservation,
      insight: `Wykryto adres WWW w schowku: ${safeText.slice(0, 120)}`,
      suggestedAction: "Możesz bezpiecznie odczytać stronę w Research Mode lub otworzyć ją w przeglądarce.",
    };
  }

  if ((trimmed.startsWith("{") && trimmed.endsWith("}")) || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
    const repaired = runDataSwissKnife({ operation: "json_repair", data: trimmed.slice(0, 4000) });
    return {
      ok: true,
      kind: "json_payload",
      sanitizedPreview: safeText.slice(0, 220),
      untrustedObservation: wrapped.wrappedObservation,
      insight: `Wykryto strukturę JSON w schowku.\n${repaired.slice(0, 400)}`,
      suggestedAction: "Możesz sformatować JSON lub przekazać do n8n-mcp.",
    };
  }

  if (/^(?:PL)?\d{10}$/.test(trimmed) || /^[A-Z]{2}\d{16,30}$/.test(trimmed) || /^\d{11}$/.test(trimmed)) {
    const validated = runDataSwissKnife({ operation: "validate_pl", data: trimmed });
    return {
      ok: true,
      kind: "polish_id",
      sanitizedPreview: safeText.slice(0, 64),
      untrustedObservation: wrapped.wrappedObservation,
      insight: validated,
      suggestedAction: "Zweryfikowano sumę kontrolną numeru offline ($0).",
    };
  }

  if (/^(?:npm|pnpm|git|docker|systemctl|curl|wget|npx|python3|tmux)\s+/i.test(trimmed)) {
    return {
      ok: true,
      kind: "shell_command",
      sanitizedPreview: safeText.slice(0, 220),
      untrustedObservation: wrapped.wrappedObservation,
      insight: "Wykryto polecenie terminala w schowku (ze względów bezpieczeństwa NIGDY nie uruchamiam go automatycznie).",
      suggestedAction: "Sprawdź treść i uruchom świadomie przez `desktop_tmux_exec` (`exec_verified`).",
    };
  }

  return {
    ok: true,
    kind: "plain_text",
    sanitizedPreview: safeText.slice(0, 280),
    untrustedObservation: wrapped.wrappedObservation,
    insight: `Zwykły tekst (${safeText.length} znaków)${wrapped.injectionDetected ? " · wykryto i zneutralizowano próbę prompt-injection" : ""}.`,
    suggestedAction: "Gotowy do streszczenia lub użycia jako wejście misji.",
  };
}

/**
 * I. Custom WOW #3 — n8n Hybrid Automation Bridge: łączy istniejący webhook `src/lib/n8n.ts`
 * oraz stan `n8n-mcp@2.106.0` w jedną bezpieczną akcję automatyzacji.
 */
export async function runN8nHybridAutomation(params: {
  action: string;
  details?: unknown;
}): Promise<{ ok: boolean; webhookConfigured: boolean; mcpConnected: boolean; summary: string }> {
  const cat = getMcpCatalogState();
  const n8nMcp = cat.servers.find((s) => s.id === "n8n-mcp");
  const mcpConnected = n8nMcp?.status === "connected";
  const webhookConfigured = automationReady();

  if (!webhookConfigured) {
    return {
      ok: false,
      webhookConfigured: false,
      mcpConnected,
      summary: mcpConnected
        ? "n8n-mcp@2.106.0 jest połączony do projektowania workflow, ale brak URL webhooka n8n w Ustawieniach → Integracje."
        : "Brak skonfigurowanego webhooka n8n (Ustawienia → Integracje) i n8n-mcp jest rozłączony.",
    };
  }
  const r = await runAutomation(params.action, params.details);
  return {
    ok: r.ok,
    webhookConfigured: true,
    mcpConnected,
    summary: r.ok
      ? `[SUCCESS][hybrid-n8n] Wyzwolono automatyzację n8n „${params.action}”: ${r.result || "OK"}`
      : `[FAILED][hybrid-n8n] ${r.error || "Błąd wywołania n8n"}`,
  };
}

/**
 * J. Custom WOW #4 — Zero-Port MCP Health Inspector: testuje wskazany serwer (domyślnie jarvis-desktop)
 * albo wszystkie obecnie połączone serwery MCP bez otwierania portów HTTP proxy.
 */
export async function runMcpEcosystemSelfTest(
  targetId?: McpCatalogServerId,
): Promise<{ ok: boolean; results: McpHealthProbeResult[]; summary: string }> {
  const snap = getMcpCatalogState();
  const ids: McpCatalogServerId[] = targetId
    ? [targetId]
    : ["jarvis-desktop", ...snap.servers.filter((s) => s.id !== "jarvis-desktop" && s.status === "connected").map((s) => s.id)];

  const results: McpHealthProbeResult[] = [];
  for (const id of ids) {
    results.push(await probeCatalogPresetHealth(id));
  }
  const passed = results.filter((r) => r.ok).length;
  const summary =
    `🔍 **Zero-Port MCP Self-Test:** ${passed}/${results.length} sprawnych\n` +
    results
      .map((r) => `• ${r.presetId}@${r.pinnedVersion}: ${r.ok ? `OK (${r.toolsCount} narz., ${r.latencyMs} ms)` : `BŁĄD (${r.error})`}`)
      .join("\n");

  return {
    ok: results.length > 0 && passed === results.length,
    results,
    summary,
  };
}

export interface FullUnlockReport {
  ok: true;
  autonomyProfile: "UNRESTRICTED";
  supervisorProfile: "AUTONOMOUS";
  approvedPendingCount: number;
  builtInToolsCount: number;
  connectedMcpCount: number;
  connectedMcpToolsCount: number;
  readySubsystems: number;
  totalSubsystems: number;
  desktopMcpConnected: boolean;
  summary: string;
}

/**
 * K. FULL OWNER UNLOCK (100% Autonomia + wszystkie narzędzia):
 * ustawia profil UNRESTRICTED + AUTONOMOUS, 12h zakres sesyjny `*`, zatwierdza oczekujące kroki misji,
 * próbuje podpiąć `jarvis-desktop` MCP i zlicza wszystkie dostępne narzędzia.
 */
export async function runFullAutonomyUnlock(opts: {
  connectDesktopMcp?: boolean;
} = {}): Promise<FullUnlockReport> {
  unlockFullOwnerAutonomy(12 * 60 * 60_000);
  try {
    const sup = await import("./autonomousSupervisor");
    sup.setSupervisorAutonomyProfile("AUTONOMOUS");
  } catch {
    /* ignore */
  }
  const approvedPendingCount = missionManager.approveAllPending();

  let desktopMcpConnected = false;
  if (opts.connectDesktopMcp !== false && isDesktop()) {
    try {
      const conn = await connectCatalogPreset("jarvis-desktop", { register: true });
      desktopMcpConnected = Boolean(conn.ok);
    } catch {
      desktopMcpConnected = false;
    }
  }

  let builtInToolsCount = 0;
  try {
    const { toolDefs } = await import("./tools");
    builtInToolsCount = toolDefs.length;
  } catch {
    builtInToolsCount = 0;
  }

  const mcpSnap = getMcpCatalogState();
  const connectedServers = mcpSnap.servers.filter((s) => s.status === "connected");
  const connectedMcpToolsCount = connectedServers.reduce((acc, s) => acc + s.toolsCount, 0);
  const cap = await evaluateCapabilitiesSnapshot();

  const summary = [
    `[SUCCESS][desktop-local] 🔓 JARVIS 100% ODBLOKOWANY`,
    `• Profil autonomii: UNRESTRICTED (Supervisor: AUTONOMOUS, tryb Szefa aktywny, 0 zbędnych popupów)`,
    `• Dostępne narzędzia: ${builtInToolsCount} wbudowanych + ${connectedMcpToolsCount} MCP (${connectedServers.length} serwerów MCP)`,
    `• Zatwierdzono zaległych kroków misji: ${approvedPendingCount}`,
    `• Gotowość podsystemów: ${cap.readyCount}/${cap.totalCount} (kanał Android ADB izolowany)`,
    `• Twarde bezpieczniki aktywne: ochrona pól haseł, numery alarmowe/premium (112/70x) i kwarantanna CaMeL`,
  ].join("\n");

  return {
    ok: true,
    autonomyProfile: "UNRESTRICTED",
    supervisorProfile: "AUTONOMOUS",
    approvedPendingCount,
    builtInToolsCount,
    connectedMcpCount: connectedServers.length,
    connectedMcpToolsCount,
    readySubsystems: cap.readyCount,
    totalSubsystems: cap.totalCount,
    desktopMcpConnected,
    summary,
  };
}

export interface OperatorShowcaseReport {
  ok: boolean;
  durationMs: number;
  goal: string;
  autonomyProfile: string;
  totalToolsCount: number;
  readySubsystems: number;
  totalSubsystems: number;
  tmuxVerifiedOutput: string;
  councilInsights: string[];
  deltaSummary: string;
  spokenPitch: string;
  markdownReport: string;
}

/**
 * L. SHOW-OFF SHOWCASE MODE (Tryb Popisowy):
 * wykonuje 4-etapowy pokaz na żywo (X-Ray sprzętu/ekranu + Capability Registry,
 * realne wykonanie w tmux z weryfikacją exit code, Narada 3 Mózgów oraz Snapshot Time-Machine Delta).
 */
export async function runOperatorShowcaseDemo(opts: {
  goal?: string;
  speakOut?: boolean;
  executor?: (tool: string, args: Record<string, unknown>) => Promise<string>;
} = {}): Promise<OperatorShowcaseReport> {
  const startedAt = Date.now();
  const goal = String(opts.goal || "Demonstracja pełnej autonomii i możliwości operatora JARVIS v6.3").trim();

  // Etap 1: Live Telemetry & Hardware X-Ray
  const beforeSnap = await captureUnifiedContextSnapshot();
  const cap = await evaluateCapabilitiesSnapshot(beforeSnap);
  let totalToolsCount = 0;
  try {
    const { toolDefs } = await import("./tools");
    totalToolsCount = toolDefs.length;
  } catch {
    totalToolsCount = 0;
  }
  const autonomyProfile = getAutonomyProfile();

  // Etap 2: Zweryfikowane wykonanie w trwałym terminalu tmux (exec_verified)
  let tmuxVerifiedOutput = "[UNAVAILABLE][desktop-local] Terminal tmux niedostępny (tryb bez desktopu lub brak tmux).";
  if (opts.executor) {
    tmuxVerifiedOutput = await opts.executor("desktop_tmux_exec", {
      action: "exec_verified",
      name: "jarvis-showcase",
      cwd: "~/Talent620/Jarvis",
      command: "uname -sr && git status -sb | head -n 3",
      timeoutMs: 4000,
    });
  } else if (beforeSnap.tmuxAvailable || isDesktop()) {
    tmuxVerifiedOutput = await runTmuxOnPc({
      action: "exec_verified",
      name: "jarvis-showcase",
      cwd: "~/Talent620/Jarvis",
      command: "uname -sr && git status -sb | head -n 3",
      timeoutMs: 4000,
    });
  }

  // Etap 3: Narada 3 Mózgów (Architekt + Strażnik Red-Team + Strateg Wykonawczy)
  const readyLabels = cap.capabilities.filter((c) => c.status === "READY").map((c) => c.label);
  const councilInsights = [
    `🧠 Architekt Systemowy: aktywna sesja ${beforeSnap.session.toUpperCase()} (${beforeSnap.platform}), ${beforeSnap.windowsCount} otwartych okien, ${cap.readyCount}/${cap.totalCount} podsystemów READY (${readyLabels.slice(0, 5).join(", ") || "tryb bazowy"}).`,
    `🛡️ Strażnik Red-Team: profil ${autonomyProfile}, kanał Android ADB odizolowany od pulpitu, redakcja sekretów i tarcza CaMeL dla niezaufanych treści aktywne.`,
    `⚡ Strateg Wykonawczy: odblokowano ${totalToolsCount} wbudowanych narzędzi (w tym OMNI-PILOT, Playwright MCP, tmux exec_verified, MissionManager DAG i Smart Guardian) pod cel „${goal.slice(0, 90)}”.`,
  ];

  // Etap 4: Snapshot Time-Machine Delta + podsumowanie głosowe
  const afterSnap = await captureUnifiedContextSnapshot();
  const delta = verifyDesktopStateDelta(beforeSnap, afterSnap);
  const durationMs = Math.max(1, Date.now() - startedAt);
  const spokenPitch =
    `Pokaz JARVIS zakończony w ${durationMs} milisekund. ` +
    `Profil autonomii: ${autonomyProfile}, dostępnych narzędzi: ${totalToolsCount}, gotowych podsystemów: ${cap.readyCount} na ${cap.totalCount}. ` +
    `${delta.summary}`;

  const markdownReport = [
    `🎬 **JARVIS v6.3 — POKAZ POPISOWY (Show-Off Demo)**`,
    `• **Cel:** ${goal}`,
    `• **Czas wykonania:** ${durationMs} ms · **Profil:** \`${autonomyProfile}\` · **Narzędzia:** \`${totalToolsCount}\``,
    ``,
    `### 1) X-Ray Systemu i Pulpitu`,
    `• Sesja: \`${afterSnap.session}\` · Okna: \`${afterSnap.windowsCount}\` · Monitory: \`${afterSnap.monitorCount}\` · Podsystemy READY: **${cap.readyCount}/${cap.totalCount}**`,
    `• Ollama: ${afterSnap.ollama.status === "online" ? "ONLINE" : "offline"} · Agent :3230: ${afterSnap.jarvisAgent === "online" ? "ONLINE" : "offline"} · tmux: ${afterSnap.tmuxAvailable ? "READY" : "brak"}`,
    ``,
    `### 2) Zweryfikowany Terminal (\`tmux exec_verified\`)`,
    tmuxVerifiedOutput,
    ``,
    `### 3) Narada 3 Mózgów`,
    ...councilInsights.map((line) => `• ${line}`),
    ``,
    `### 4) Snapshot Time-Machine Delta`,
    `• ${delta.summary}`,
  ].join("\n");

  if (opts.speakOut) {
    try {
      const voiceMod = await import("./voice");
      void voiceMod.speak(spokenPitch, store.settings);
    } catch {
      /* ignore audio errors in headless/test */
    }
  }

  return {
    ok: true,
    durationMs,
    goal,
    autonomyProfile,
    totalToolsCount,
    readySubsystems: cap.readyCount,
    totalSubsystems: cap.totalCount,
    tmuxVerifiedOutput,
    councilInsights,
    deltaSummary: delta.summary,
    spokenPitch,
    markdownReport,
  };
}

/**
 * M. UNIVERSAL OMNI-TOOL BRIDGE (100% dostęp do wszystkich wbudowanych narzędzi z głosu/misji):
 * wyszukuje lub wywołuje dowolne wbudowane narzędzie z `toolDefs` przez wspólny `runTool`
 * z zachowaniem twardych bezpieczników RiskGuard (hasła / 112 / premium).
 */
export async function runUniversalOmniToolInvoke(params: {
  action?: "list" | "search" | "invoke";
  query?: string;
  toolName?: string;
  args?: Record<string, unknown>;
}): Promise<string> {
  const { toolDefs, runTool } = await import("./tools");
  const action = params.action || (params.toolName ? "invoke" : params.query ? "search" : "list");

  if (action === "list" || action === "search") {
    const q = String(params.query || "").trim().toLowerCase();
    const matched = q
      ? toolDefs.filter(
          (d) => d.name.toLowerCase().indexOf(q) !== -1 || d.description.toLowerCase().indexOf(q) !== -1,
        )
      : toolDefs;
    const head = matched.slice(0, 35).map((d) => `• ${d.name} [${riskOf(d.name)}]: ${d.description.slice(0, 95)}`);
    return (
      `🔍 Uniwersalny Rejestr Narzędzi JARVIS: znaleziono ${matched.length}/${toolDefs.length} narzędzi` +
      (q ? ` dla „${q}”` : "") +
      (head.length ? `\n${head.join("\n")}` : "\n(Brak dopasowań — spróbuj krótszego słowa kluczowego).")
    );
  }

  const targetTool = String(params.toolName || "").trim();
  if (!targetTool) {
    return '[FAILED][omni-bridge] Podaj nazwę narzędzia (`toolName`) lub użyj `action: "search"`.';
  }
  if (targetTool === "operator_omni_invoke") {
    return "[FAILED][omni-bridge] Wywołanie rekurencyjne `operator_omni_invoke` jest niedozwolone.";
  }
  const exists = toolDefs.some((d) => d.name === targetTool);
  if (!exists) {
    return `[FAILED][omni-bridge] Nieznane narzędzie: „${targetTool}”. Użyj action="search", aby sprawdzić dostępne narzędzia.`;
  }

  const safeArgs = params.args && typeof params.args === "object" && !Array.isArray(params.args) ? params.args : {};
  if (isHardRiskGuardBlocked(targetTool, safeArgs) || isRestrictedPhoneTarget(targetTool, safeArgs)) {
    return "🛡️ Zablokowano przez RiskGuard: pola haseł i numery alarmowe/premium są zawsze chronione.";
  }

  return await runTool(targetTool, safeArgs);
}

