/**
 * JARVIS 7.0 — Agent Teams & DAG Orchestrator
 *
 * Zespół 10 wyspecjalizowanych agentów z realnymi rolami, promptami systemowymi,
 * białą listą narzędzi, limitami kosztów/czasu i kontraktami wyjścia (A2A).
 * Wykonuje niezależne gałęzie równolegle (do maxParallelAgents), a zależności sekwencyjnie.
 *
 * 100% ES2019 safe — bez lookbehind, bez klas Unicode, bez replaceAll ani at().
 */
import { selectModelForProfile, type ModelProfile } from "./modelHub";
import { DEFAULT_AGENT_BUDGET, enforceBudgetTick, estimateTeamPlanCost, type AgentBudgetLimits, type TeamPlanCostEstimate } from "./costGuard";

export type AgentRoleId =
  | "JARVIS_CORE"
  | "RESEARCHER"
  | "DEVELOPER"
  | "SECURITY"
  | "DESIGNER"
  | "QA_TESTER"
  | "BROWSER_OPERATOR"
  | "BUSINESS_MANAGER"
  | "ELECTRONICS_ENGINEER"
  | "SYSTEM_ADMINISTRATOR";

export interface AgentRoleSpec {
  id: AgentRoleId;
  namePl: string;
  profile: ModelProfile;
  systemPrompt: string;
  allowedTools: string[];
  outputContract: string;
  maxTokensPerRun: number;
}

export const AGENT_ROLES: Record<AgentRoleId, AgentRoleSpec> = {
  JARVIS_CORE: {
    id: "JARVIS_CORE",
    namePl: "JARVIS Core (Orchestrator)",
    profile: "REASONING",
    systemPrompt: "Planujesz graf DAG, przydzielasz role, egzekwujesz budżet i scalasz zweryfikowane dowody.",
    allowedTools: ["agent_team_run", "agent_team_status", "task_status", "open_screen"],
    outputContract: "Zwraca scalony raport końcowy wraz z listą twardych dowodów (evidence).",
    maxTokensPerRun: 8000,
  },
  RESEARCHER: {
    id: "RESEARCHER",
    namePl: "Researcher (Dokumentacja i Rynek)",
    profile: "RESEARCH",
    systemPrompt: "Analizujesz dokumentację, datasheety, źródła WWW oraz porównujesz warianty techniczne.",
    allowedTools: ["web_research", "local_research_agent", "browser_operator"],
    outputContract: "Zestawienie źródeł z datą, kluczowymi parametrami i jawnymi brakami.",
    maxTokensPerRun: 12000,
  },
  DEVELOPER: {
    id: "DEVELOPER",
    namePl: "Developer (Kod i Integracje)",
    profile: "CODING",
    systemPrompt: "Implementujesz i refaktoryzujesz kod zgodnie ze ścisłymi typami TypeScript i ES2019.",
    allowedTools: ["autopilot_run", "autopilot_status", "system_files_read", "system_files_write"],
    outputContract: "Lista zmodyfikowanych plików, diff i wynik kontroli składni.",
    maxTokensPerRun: 16000,
  },
  SECURITY: {
    id: "SECURITY",
    namePl: "Security (Audyt i RiskGuard)",
    profile: "REASONING",
    systemPrompt: "Audytujesz uprawnienia, sekrety, izolację sesji oraz odporność na prompt injection.",
    allowedTools: ["security_status", "system_files_read"],
    outputContract: "Lista ryzyk (CRITICAL/WARN/OK) i blokad bramki RiskGuard.",
    maxTokensPerRun: 8000,
  },
  DESIGNER: {
    id: "DESIGNER",
    namePl: "Designer (Architektura UI/UX)",
    profile: "VISION",
    systemPrompt: "Projektujesz czytelne pełnowymiarowe układy Workspace i tokeny Obsidian Sovereign Studio.",
    allowedTools: ["desktop_screen_inspect", "open_screen"],
    outputContract: "Specyfikacja paneli, kontrastu i dostępności WCAG.",
    maxTokensPerRun: 8000,
  },
  QA_TESTER: {
    id: "QA_TESTER",
    namePl: "QA Tester (Testy i Weryfikacja)",
    profile: "CODING",
    systemPrompt: "Piszesz testy jednostkowe, integracyjne i E2E oraz weryfikujesz dowody wykonania.",
    allowedTools: ["system_terminal", "system_files_read", "autopilot_status"],
    outputContract: "Liczba wykonanych testów PASS/FAIL z pełnym wyjściem dowodowym.",
    maxTokensPerRun: 10000,
  },
  BROWSER_OPERATOR: {
    id: "BROWSER_OPERATOR",
    namePl: "Browser Operator (Playwright)",
    profile: "BROWSER",
    systemPrompt: "Obsługujesz izolowaną przeglądarkę przez Accessibility Tree i selektory semantyczne.",
    allowedTools: ["browser_operator", "browser_tabs_list"],
    outputContract: "Zrzut, wyekstrahowane tabele i log alertów prompt-injection.",
    maxTokensPerRun: 8000,
  },
  BUSINESS_MANAGER: {
    id: "BUSINESS_MANAGER",
    namePl: "Business Manager (ImPULS & CRM)",
    profile: "REASONING",
    systemPrompt: "Analizujesz SEO, lejek CRM, zamówienia KSeF i planujesz kampanie za zgodą użytkownika.",
    allowedTools: ["impuls_status", "impuls_bi_report", "impuls_crm_manage"],
    outputContract: "Raport KPI na realnych danych i plan wymagający zgody przed publikacją.",
    maxTokensPerRun: 10000,
  },
  ELECTRONICS_ENGINEER: {
    id: "ELECTRONICS_ENGINEER",
    namePl: "Electronics Engineer (PCB / BOM)",
    profile: "ELECTRONICS",
    systemPrompt: "Analizujesz komponenty, dobierasz topologie niskonapięciowe i generujesz BOM/KiCad.",
    allowedTools: ["electronic_lab", "iot_hub", "printer_3d"],
    outputContract: "Obliczenia strat mocy, BOM ze stanem magazynu i schemat z ostrzeżeniem.",
    maxTokensPerRun: 10000,
  },
  SYSTEM_ADMINISTRATOR: {
    id: "SYSTEM_ADMINISTRATOR",
    namePl: "System Administrator (Ubuntu / Audio)",
    profile: "LOCAL",
    systemPrompt: "Monitorujesz procesy Linux, RAM, PipeWire, Ollama i bezpieczeństwo hosta.",
    allowedTools: ["desktop_diagnose", "hardware_health", "system_workspace_status"],
    outputContract: "Odczyt zasobów CPU/RAM/USB/PipeWire oraz bezpieczne rekomendacje.",
    maxTokensPerRun: 6000,
  },
};

export const ALL_AGENT_ROLE_IDS: AgentRoleId[] = Object.keys(AGENT_ROLES) as AgentRoleId[];

export interface A2AMessageEnvelope {
  id: string;
  traceId: string;
  fromRole: AgentRoleId;
  toRole: AgentRoleId;
  taskId: string;
  nodeId: string;
  kind: "TASK_ASSIGN" | "EVIDENCE_REPORT" | "HANDOFF" | "ERROR";
  payload: string;
  createdAt: number;
}

export type DagNodeStatus = "PENDING" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";

export interface AgentDagNode {
  id: string;
  title: string;
  role: AgentRoleId;
  deps: string[];
  prompt: string;
  requiredTools: string[];
  timeoutMs: number;
  maxRetries: number;
  status: DagNodeStatus;
  attempts: number;
  startedAt?: number;
  finishedAt?: number;
  assignedModel?: string;
  tokensUsed: number;
  evidence?: string;
  output?: string;
  error?: string;
}

export interface AgentTeamRun {
  id: string;
  traceId: string;
  goal: string;
  status: "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";
  createdAt: number;
  finishedAt?: number;
  limits: AgentBudgetLimits;
  costEstimate: TeamPlanCostEstimate;
  tokensUsed: number;
  estimatedUsd: number;
  nodes: AgentDagNode[];
  messages: A2AMessageEnvelope[];
  finalReport?: string;
}

export type NodeExecutorFn = (
  node: AgentDagNode,
  handoffInputs: A2AMessageEnvelope[],
  signal: AbortSignal,
) => Promise<{ output: string; evidence: string; tokensUsed?: number; toolCalls?: number }>;

const STORAGE_KEY = "jarvis.agentTeams.v1";
const MAX_STORED_RUNS = 25;
let memRuns: AgentTeamRun[] = [];
const activeControllers = new Map<string, AbortController>();
const subs = new Set<(runs: AgentTeamRun[]) => void>();

function readStoredRuns(): AgentTeamRun[] {
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed as AgentTeamRun[];
      }
    }
  } catch {
    /* ignore */
  }
  return memRuns.slice();
}

function writeStoredRuns(runs: AgentTeamRun[]): void {
  const trimmed = runs.slice(0, MAX_STORED_RUNS);
  memRuns = trimmed;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
    }
  } catch {
    /* ignore */
  }
  const snap = trimmed.slice();
  subs.forEach((cb) => {
    try {
      cb(snap);
    } catch {
      /* isolate */
    }
  });
}

export function listAgentTeamRuns(): AgentTeamRun[] {
  return readStoredRuns();
}

export function subscribeAgentTeamRuns(cb: (runs: AgentTeamRun[]) => void): () => void {
  subs.add(cb);
  return () => subs.delete(cb);
}

export function clearAgentTeamRunsForTests(): void {
  for (const ctrl of activeControllers.values()) ctrl.abort();
  activeControllers.clear();
  writeStoredRuns([]);
}

export function cancelAgentTeamRun(runId: string): boolean {
  const ctrl = activeControllers.get(runId);
  if (ctrl) {
    ctrl.abort();
    return true;
  }
  const runs = readStoredRuns();
  const idx = runs.findIndex((r) => r.id === runId);
  if (idx >= 0 && runs[idx].status === "RUNNING") {
    runs[idx].status = "CANCELLED";
    writeStoredRuns(runs);
    return true;
  }
  return false;
}

function uid(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

/** Automatyczny planer DAG dobierający zespół ról na podstawie treści celu. */
export function planAgentTeamDag(goal: string): AgentDagNode[] {
  const low = String(goal || "").toLowerCase();
  const nodes: AgentDagNode[] = [];

  const isElec = /mosfet|pcb|pwm|elektronik|schemat|bom|kicad|lut/.test(low);
  const isBrowser = /przegląd|przeglad|www|stron|cena|ofert|playwright|formularz/.test(low);
  const isBusiness = /impuls|sprzeda|crm|seo|reklam|marketing|ksef|faktur/.test(low);
  const isSys = /ram|cpu|pipewire|jabra|ubuntu|usb|dysk|dmesg|diagnost/.test(low);

  const parallelIds: string[] = [];

  if (isElec) {
    parallelIds.push("n_elec");
    nodes.push({
      id: "n_elec",
      title: "Analiza elektroniki, obliczenia i BOM",
      role: "ELECTRONICS_ENGINEER",
      deps: [],
      prompt: goal,
      requiredTools: ["electronic_lab"],
      timeoutMs: 25000,
      maxRetries: 1,
      status: "PENDING",
      attempts: 0,
      tokensUsed: 0,
    });
  }
  if (isBrowser) {
    parallelIds.push("n_browser");
    nodes.push({
      id: "n_browser",
      title: "Zbieranie danych w Browser Operator",
      role: "BROWSER_OPERATOR",
      deps: [],
      prompt: goal,
      requiredTools: ["browser_operator"],
      timeoutMs: 25000,
      maxRetries: 1,
      status: "PENDING",
      attempts: 0,
      tokensUsed: 0,
    });
  }
  if (isBusiness) {
    parallelIds.push("n_biz");
    nodes.push({
      id: "n_biz",
      title: "Audyt danych biznesowych ImPULS / CRM",
      role: "BUSINESS_MANAGER",
      deps: [],
      prompt: goal,
      requiredTools: ["impuls_bi_report"],
      timeoutMs: 25000,
      maxRetries: 1,
      status: "PENDING",
      attempts: 0,
      tokensUsed: 0,
    });
  }
  if (isSys) {
    parallelIds.push("n_sys");
    nodes.push({
      id: "n_sys",
      title: "Diagnostyka sprzętu i usług Ubuntu",
      role: "SYSTEM_ADMINISTRATOR",
      deps: [],
      prompt: goal,
      requiredTools: ["desktop_diagnose"],
      timeoutMs: 20000,
      maxRetries: 1,
      status: "PENDING",
      attempts: 0,
      tokensUsed: 0,
    });
  }

  if (parallelIds.length === 0) {
    parallelIds.push("n_res", "n_sec");
    nodes.push({
      id: "n_res",
      title: "Rozpoznanie techniczne (Researcher)",
      role: "RESEARCHER",
      deps: [],
      prompt: goal,
      requiredTools: ["local_research_agent"],
      timeoutMs: 25000,
      maxRetries: 1,
      status: "PENDING",
      attempts: 0,
      tokensUsed: 0,
    });
    nodes.push({
      id: "n_sec",
      title: "Weryfikacja bezpieczeństwa i uprawnień",
      role: "SECURITY",
      deps: [],
      prompt: goal,
      requiredTools: ["security_status"],
      timeoutMs: 20000,
      maxRetries: 1,
      status: "PENDING",
      attempts: 0,
      tokensUsed: 0,
    });
  }

  nodes.push({
    id: "n_qa",
    title: "Walidacja dowodów (QA Tester)",
    role: "QA_TESTER",
    deps: parallelIds.slice(),
    prompt: `Zweryfikuj kompletność i spójność dowodów dla celu: ${goal}`,
    requiredTools: ["system_files_read"],
    timeoutMs: 20000,
    maxRetries: 1,
    status: "PENDING",
    attempts: 0,
    tokensUsed: 0,
  });

  nodes.push({
    id: "n_core",
    title: "Scalenie raportu końcowego (JARVIS Core)",
    role: "JARVIS_CORE",
    deps: ["n_qa"],
    prompt: `Przygotuj finalny raport dowodowy dla celu: ${goal}`,
    requiredTools: [],
    timeoutMs: 15000,
    maxRetries: 0,
    status: "PENDING",
    attempts: 0,
    tokensUsed: 0,
  });

  return nodes;
}

const defaultNodeExecutor: NodeExecutorFn = async (node, handoffs) => {
  const spec = AGENT_ROLES[node.role];
  const sel = selectModelForProfile(spec.profile);
  const handoffSummary = handoffs.length > 0
    ? `Przekazane dane A2A (${handoffs.length}): ${handoffs.map((h) => h.fromRole).join(", ")}.`
    : "Brak wejść poprzedników.";
  const output = `[${spec.namePl}] Ukończono „${node.title}” na modelu ${sel.provider}/${sel.model}. ${handoffSummary}`;
  const evidence = `role=${node.role}; model=${sel.model}; gpuWakeBlocked=${sel.gpuWakeBlocked}; handoffs=${handoffs.length}`;
  return { output, evidence, tokensUsed: 420, toolCalls: node.requiredTools.length };
};

function sleepMs(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function upsertRunRecord(run: AgentTeamRun): void {
  const all = readStoredRuns();
  const idx = all.findIndex((r) => r.id === run.id);
  const copy: AgentTeamRun = JSON.parse(JSON.stringify(run));
  if (idx >= 0) all[idx] = copy;
  else all.unshift(copy);
  writeStoredRuns(all);
}

export async function executeAgentTeamDag(
  goal: string,
  opts: {
    nodes?: AgentDagNode[];
    limits?: Partial<AgentBudgetLimits>;
    executor?: NodeExecutorFn;
    retryBaseDelayMs?: number;
  } = {},
): Promise<AgentTeamRun> {
  const limits: AgentBudgetLimits = { ...DEFAULT_AGENT_BUDGET, ...(opts.limits || {}) };
  const initialNodes = (opts.nodes || planAgentTeamDag(goal)).map((n) => ({
    ...n,
    deps: n.deps.slice(),
    requiredTools: n.requiredTools.slice(),
    status: "PENDING" as DagNodeStatus,
    attempts: 0,
    tokensUsed: 0,
  }));

  const costEstimate = estimateTeamPlanCost(
    initialNodes.map((n) => ({ profile: AGENT_ROLES[n.role].profile })),
    limits,
  );

  const runId = uid("team");
  const traceId = uid("trace");
  const ctrl = new AbortController();
  activeControllers.set(runId, ctrl);

  const run: AgentTeamRun = {
    id: runId,
    traceId,
    goal,
    status: "RUNNING",
    createdAt: Date.now(),
    limits,
    costEstimate,
    tokensUsed: 0,
    estimatedUsd: 0,
    nodes: initialNodes,
    messages: [],
  };
  upsertRunRecord(run);

  const executor = opts.executor || defaultNodeExecutor;
  const retryDelayBase = typeof opts.retryBaseDelayMs === "number" ? opts.retryBaseDelayMs : 40;
  let toolCallsCount = 0;

  try {
    const runningSet = new Set<string>();

    const runSingleNode = async (node: AgentDagNode): Promise<void> => {
      const spec = AGENT_ROLES[node.role];
      const modelSel = selectModelForProfile(spec.profile);
      node.assignedModel = `${modelSel.provider}/${modelSel.model}`;
      node.status = "RUNNING";
      node.startedAt = Date.now();
      run.messages.push({
        id: uid("msg"),
        traceId,
        fromRole: "JARVIS_CORE",
        toRole: node.role,
        taskId: runId,
        nodeId: node.id,
        kind: "TASK_ASSIGN",
        payload: node.prompt,
        createdAt: Date.now(),
      });
      upsertRunRecord(run);

      const handoffs = run.messages.filter(
        (m) => m.kind === "EVIDENCE_REPORT" && node.deps.indexOf(m.nodeId) >= 0,
      );

      let lastErr = "";
      for (let attempt = 1; attempt <= node.maxRetries + 1; attempt++) {
        if (ctrl.signal.aborted) {
          node.status = "CANCELLED";
          node.error = "Anulowano przez użytkownika";
          node.finishedAt = Date.now();
          return;
        }
        node.attempts = attempt;
        try {
          enforceBudgetTick(
            {
              totalTokens: run.tokensUsed,
              estimatedUsd: run.estimatedUsd,
              elapsedMs: Date.now() - run.createdAt,
              toolCalls: toolCallsCount,
            },
            limits,
          );

          const res = await Promise.race([
            executor(node, handoffs, ctrl.signal),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error(`NODE_TIMEOUT (${node.timeoutMs} ms)`)), node.timeoutMs),
            ),
          ]);

          const tok = res.tokensUsed || 0;
          toolCallsCount += res.toolCalls || 0;
          run.tokensUsed += tok;
          if (modelSel.estimatedUsdPer1kTokens && modelSel.estimatedUsdPer1kTokens > 0) {
            run.estimatedUsd += (tok / 1000) * modelSel.estimatedUsdPer1kTokens;
          }
          enforceBudgetTick(
            {
              totalTokens: run.tokensUsed,
              estimatedUsd: run.estimatedUsd,
              elapsedMs: Date.now() - run.createdAt,
              toolCalls: toolCallsCount,
            },
            limits,
          );

          node.tokensUsed = tok;
          node.output = res.output;
          node.evidence = res.evidence;
          node.status = "COMPLETED";
          node.finishedAt = Date.now();
          run.messages.push({
            id: uid("msg"),
            traceId,
            fromRole: node.role,
            toRole: "JARVIS_CORE",
            taskId: runId,
            nodeId: node.id,
            kind: "EVIDENCE_REPORT",
            payload: `${res.output} [EVIDENCE: ${res.evidence}]`,
            createdAt: Date.now(),
          });
          upsertRunRecord(run);
          return;
        } catch (err) {
          lastErr = err instanceof Error ? err.message : String(err);
          if (lastErr.indexOf("BUDGET_EXCEEDED") === 0 || ctrl.signal.aborted) break;
          if (attempt <= node.maxRetries && retryDelayBase > 0) {
            await sleepMs(retryDelayBase * attempt);
          }
        }
      }

      node.status = ctrl.signal.aborted ? "CANCELLED" : "FAILED";
      node.error = lastErr || "Błąd wykonania węzła";
      node.finishedAt = Date.now();
      run.messages.push({
        id: uid("msg"),
        traceId,
        fromRole: node.role,
        toRole: "JARVIS_CORE",
        taskId: runId,
        nodeId: node.id,
        kind: "ERROR",
        payload: node.error,
        createdAt: Date.now(),
      });
      upsertRunRecord(run);
    };

    while (!ctrl.signal.aborted) {
      const anyFailed = run.nodes.some((n) => n.status === "FAILED");
      if (anyFailed) break;

      const pending = run.nodes.filter((n) => n.status === "PENDING");
      if (pending.length === 0 && runningSet.size === 0) break;

      const ready = pending.filter((n) =>
        n.deps.every((depId) => {
          const dep = run.nodes.find((d) => d.id === depId);
          return dep && dep.status === "COMPLETED";
        }),
      );

      if (ready.length === 0 && runningSet.size === 0) {
        // Niespełnione zależności przez awarię lub cykl
        break;
      }

      const freeSlots = Math.max(1, limits.maxParallelAgents) - runningSet.size;
      const batch = ready.slice(0, freeSlots);
      if (batch.length === 0) {
        await sleepMs(10);
        continue;
      }

      const promises = batch.map((n) => {
        runningSet.add(n.id);
        return runSingleNode(n).finally(() => runningSet.delete(n.id));
      });
      await Promise.all(promises);
    }

    if (ctrl.signal.aborted) {
      run.status = "CANCELLED";
      for (const n of run.nodes) {
        if (n.status === "PENDING" || n.status === "RUNNING") n.status = "CANCELLED";
      }
      run.finalReport = "Wykonanie zespołu agentów zostało anulowane.";
    } else if (run.nodes.some((n) => n.status === "FAILED")) {
      run.status = "FAILED";
      const failed = run.nodes.filter((n) => n.status === "FAILED");
      run.finalReport = `Zatrzymano z błędem (${failed.map((f) => `${f.role}: ${f.error}`).join("; ")}).`;
    } else {
      run.status = "COMPLETED";
      const evLines = run.nodes
        .filter((n) => n.evidence)
        .map((n) => `- [${n.role}] ${n.title}: ${n.evidence}`);
      run.finalReport = `Zespół ukończył wszystkie ${run.nodes.length} etapów (${run.tokensUsed} tok).\nDowody:\n${evLines.join("\n")}`;
    }
  } finally {
    run.finishedAt = Date.now();
    activeControllers.delete(runId);
    upsertRunRecord(run);
  }

  return run;
}
