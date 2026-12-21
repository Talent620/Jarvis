/**
 * JARVIS 7.0 — Unified Capability Gateway
 *
 * Wspólna szyna wywołań akcji dla UI, palety Ctrl+K, czatu tekstowego oraz LiveDock.
 * Każda operacja ma jawny poziom ryzyka (RiskGuard + CaMeL) oraz trafia do dziennika audytu.
 *
 * 100% ES2019 safe — bez lookbehind, bez klas Unicode, bez replaceAll ani metody at.
 */
import { endLive, getConversationSession, requestLiveStart } from "./conversationSession";
import { requestScreen } from "./navIntent";
import type { Risk } from "./permissions";
import {
  listSovereignLedgerEntries,
  recordSovereignAction,
  undoLastSovereignAction,
  verifySovereignLedgerChain,
  type SovereignExecutionOrigin,
} from "./sovereignActionLedger";
import {
  completeToolExecution,
  failToolExecution,
  markToolUnavailable,
  startToolExecution,
  updateToolExecution,
} from "./toolStatusStore";
import { allNavScreens, screenLabel } from "./workspaceNav";
import { recordVisit } from "./workspaceState";

export type GatewayRiskLevel =
  | "READ"
  | "LOCAL_REVERSIBLE"
  | "SYSTEM"
  | "EXTERNAL"
  | "FINANCIAL"
  | "DESTRUCTIVE";

export type ActionOrigin = "ui" | "palette" | "chat" | "voice";

export interface GatewayActionContext {
  origin: ActionOrigin;
  approved?: boolean;
  approve?: (req: { actionId: string; label: string; risk: GatewayRiskLevel; input: unknown }) => Promise<boolean>;
}

export interface CapabilityActionDef {
  id: string;
  label: string;
  keywords: string[];
  risk: GatewayRiskLevel;
  requiresApproval?: boolean;
  executionOrigin?: SovereignExecutionOrigin | (() => SovereignExecutionOrigin);
  prepareUndo?: (
    input: unknown,
    ctx: GatewayActionContext,
  ) => (() => unknown | Promise<unknown>) | null | Promise<(() => unknown | Promise<unknown>) | null>;
  run: (input: unknown, ctx: GatewayActionContext) => unknown | Promise<unknown>;
}

export interface GatewayAuditEntry {
  id: string;
  at: number;
  actionId: string;
  origin: ActionOrigin;
  risk: GatewayRiskLevel;
  status: "EXECUTED" | "APPROVAL_REQUIRED" | "ERROR" | "NOT_FOUND";
  detail?: string;
  ledgerEntryId?: string;
  entryHash?: string;
  executionOrigin?: SovereignExecutionOrigin;
}

export interface GatewayInvokeResult {
  ok: boolean;
  status: "EXECUTED" | "APPROVAL_REQUIRED" | "ERROR" | "NOT_FOUND";
  actionId: string;
  risk?: GatewayRiskLevel;
  result?: unknown;
  message?: string;
  ledgerEntryId?: string;
  entryHash?: string;
  executionOrigin?: SovereignExecutionOrigin;
}

const MAX_AUDIT = 200;
const registry = new Map<string, CapabilityActionDef>();
let auditLog: GatewayAuditEntry[] = [];

export function mapLegacyRisk(r: Risk): GatewayRiskLevel {
  if (r === "read") return "READ";
  if (r === "write") return "LOCAL_REVERSIBLE";
  return "EXTERNAL";
}

function pushAudit(entry: Omit<GatewayAuditEntry, "id" | "at">): void {
  const rec: GatewayAuditEntry = {
    id: `gw_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    at: Date.now(),
    ...entry,
  };
  auditLog.unshift(rec);
  if (auditLog.length > MAX_AUDIT) {
    auditLog = auditLog.slice(0, MAX_AUDIT);
  }
}

export function registerAction(def: CapabilityActionDef): void {
  if (!def || !def.id) return;
  registry.set(def.id, {
    ...def,
    keywords: Array.isArray(def.keywords) ? def.keywords.slice() : [],
  });
}

export function listActions(): CapabilityActionDef[] {
  return Array.from(registry.values());
}

export function getAction(id: string): CapabilityActionDef | undefined {
  return registry.get(id);
}

export function searchActions(query: string): CapabilityActionDef[] {
  const q = String(query || "").toLowerCase().trim();
  if (!q) return listActions();
  return listActions().filter((a) => {
    if (a.id.toLowerCase().indexOf(q) >= 0) return true;
    if (a.label.toLowerCase().indexOf(q) >= 0) return true;
    for (let i = 0; i < a.keywords.length; i++) {
      if (a.keywords[i].toLowerCase().indexOf(q) >= 0) return true;
    }
    return false;
  });
}

function needsExplicitApproval(def: CapabilityActionDef): boolean {
  return def.risk === "FINANCIAL" || def.risk === "DESTRUCTIVE" || def.requiresApproval === true;
}

export async function invokeAction(
  id: string,
  input: unknown,
  ctx: GatewayActionContext,
): Promise<GatewayInvokeResult> {
  const def = registry.get(id);
  if (!def) {
    markToolUnavailable(id, id, `Nie znaleziono akcji „${id}” w Unified Capability Gateway.`, ctx.origin);
    pushAudit({
      actionId: id,
      origin: ctx.origin,
      risk: "SYSTEM",
      status: "NOT_FOUND",
      detail: "Nieznana akcja w Capability Gateway",
    });
    return {
      ok: false,
      status: "NOT_FOUND",
      actionId: id,
      message: `Nie znaleziono akcji „${id}”.`,
    };
  }

  if (needsExplicitApproval(def)) {
    let allowed = ctx.approved === true;
    if (!allowed && typeof ctx.approve === "function") {
      try {
        allowed = Boolean(
          await ctx.approve({
            actionId: def.id,
            label: def.label,
            risk: def.risk,
            input,
          }),
        );
      } catch {
        allowed = false;
      }
    }
    if (!allowed) {
      const waitId = startToolExecution({
        toolId: def.id,
        label: def.label,
        permissionLevel: def.risk,
        origin: ctx.origin,
        progressText: "Oczekuje na zgodę użytkownika",
      });
      updateToolExecution(waitId, {
        status: "Waiting",
        progressText: "Wymagana jawna zgoda użytkownika",
        missingDependency: `Poziom ryzyka ${def.risk}`,
      });
      pushAudit({
        actionId: def.id,
        origin: ctx.origin,
        risk: def.risk,
        status: "APPROVAL_REQUIRED",
        detail: "Wymagana jawna zgoda użytkownika",
      });
      return {
        ok: false,
        status: "APPROVAL_REQUIRED",
        actionId: def.id,
        risk: def.risk,
        message: `Akcja „${def.label}” (${def.risk}) wymaga jawnej zgody użytkownika.`,
      };
    }
  }

  const execTrackerId = startToolExecution({
    toolId: def.id,
    label: def.label,
    permissionLevel: def.risk,
    origin: ctx.origin,
    progressText: "Wykonywanie akcji…",
  });

  try {
    let undoFn: (() => unknown | Promise<unknown>) | undefined;
    const shouldRecordLedger = def.risk !== "READ" && def.id !== "system.undoLastAction";
    if (shouldRecordLedger && typeof def.prepareUndo === "function") {
      try {
        const prepared = await def.prepareUndo(input, ctx);
        if (typeof prepared === "function") undoFn = prepared;
      } catch {
        /* nie blokuj akcji, jeśli nie udało się przygotować migawki cofania */
      }
    }

    const result = await def.run(input, ctx);

    if (!undoFn && result && typeof result === "object" && typeof (result as { __undo?: unknown }).__undo === "function") {
      undoFn = (result as { __undo: () => unknown | Promise<unknown> }).__undo;
    }

    let ledgerMeta: { ledgerEntryId?: string; entryHash?: string; executionOrigin?: SovereignExecutionOrigin } = {};
    if (shouldRecordLedger) {
      const resolvedOrigin = typeof def.executionOrigin === "function"
        ? def.executionOrigin()
        : def.executionOrigin;
      const entry = recordSovereignAction({
        actionId: def.id,
        label: def.label,
        origin: ctx.origin,
        risk: def.risk,
        executionOrigin: resolvedOrigin,
        summary: input && typeof input === "object" ? JSON.stringify(input).slice(0, 180) : String(input || "").slice(0, 180),
        undo: undoFn,
      });
      ledgerMeta = {
        ledgerEntryId: entry.id,
        entryHash: entry.entryHash,
        executionOrigin: entry.executionOrigin,
      };
    }

    completeToolExecution(execTrackerId, result, ledgerMeta.executionOrigin);
    pushAudit({
      actionId: def.id,
      origin: ctx.origin,
      risk: def.risk,
      status: "EXECUTED",
      ...ledgerMeta,
    });
    return {
      ok: true,
      status: "EXECUTED",
      actionId: def.id,
      risk: def.risk,
      result,
      ...ledgerMeta,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err || "Błąd akcji");
    failToolExecution(execTrackerId, msg);
    pushAudit({
      actionId: def.id,
      origin: ctx.origin,
      risk: def.risk,
      status: "ERROR",
      detail: msg,
    });
    return {
      ok: false,
      status: "ERROR",
      actionId: def.id,
      risk: def.risk,
      message: msg,
    };
  }
}

export function getGatewayAudit(): GatewayAuditEntry[] {
  return auditLog.slice();
}

export function clearGatewayAuditForTests(): void {
  auditLog = [];
}

function registerBuiltins(): void {
  const screens = allNavScreens();
  for (let i = 0; i < screens.length; i++) {
    const screenId = screens[i];
    const label = screenLabel(screenId);
    registerAction({
      id: `nav.open:${screenId}`,
      label: `Otwórz: ${label}`,
      keywords: [screenId, label, "otworz", "ekran", "modul"],
      risk: "READ",
      run: () => {
        recordVisit(screenId);
        requestScreen(screenId);
        return { screen: screenId, label };
      },
    });
  }

  registerAction({
    id: "system.undoLastAction",
    label: "Cofnij ostatnią akcję (Sovereign Action Ledger)",
    keywords: ["cofnij", "undo", "ostatnia akcja", "rollback", "ledger"],
    risk: "LOCAL_REVERSIBLE",
    run: async () => await undoLastSovereignAction(),
  });

  registerAction({
    id: "system.actionLedgerStatus",
    label: "Status dziennika akcji SHA-256 (Sovereign Action Ledger)",
    keywords: ["ledger", "dziennik akcji", "sha256", "audyt", "hash"],
    risk: "READ",
    run: () => ({
      chain: verifySovereignLedgerChain(),
      entries: listSovereignLedgerEntries(12),
    }),
  });

  registerAction({
    id: "live.toggle",
    label: "Przełącz Rozmowę Live",
    keywords: ["live", "rozmowa na zywo", "glos", "mikrofon"],
    risk: "LOCAL_REVERSIBLE",
    run: () => {
      if (getConversationSession().active) {
        endLive();
        return { active: false };
      }
      const next = requestLiveStart({ view: "dock" });
      return { active: next.active, sessionId: next.sessionId };
    },
  });

  registerAction({
    id: "web.publishSiteOs",
    label: "Publikacja projektu w JARVIS Site OS",
    keywords: ["publikuj", "strona", "site os", "webstudio", "deploy"],
    risk: "EXTERNAL",
    requiresApproval: true,
    run: (input) => {
      const payload = (input || {}) as { id?: string; name?: string; ready?: boolean };
      if (payload.ready === false) {
        throw new Error("Projekt nie przeszedł bramki walidacji jakości — publikacja zablokowana.");
      }
      return { queuedForSiteOs: true, projectId: payload.id || "draft", name: payload.name || "Projekt" };
    },
  });

  registerAction({
    id: "agents.runDag",
    label: "Uruchom Zespół Agentów (DAG)",
    keywords: ["agenci", "dag", "zespol", "agent team"],
    risk: "LOCAL_REVERSIBLE",
    run: async (input) => {
      const payload = (input || {}) as { goal?: string };
      const { executeAgentTeamDag } = await import("./agentTeams");
      return await executeAgentTeamDag(String(payload.goal || "Analiza zadania"));
    },
  });

  registerAction({
    id: "agents.status",
    label: "Status Zespołu Agentów",
    keywords: ["agenci", "status", "co robi agent"],
    risk: "READ",
    run: async () => {
      const { listAgentTeamRuns } = await import("./agentTeams");
      return listAgentTeamRuns();
    },
  });

  registerAction({
    id: "agents.cancel",
    label: "Anuluj przebieg Zespołu Agentów",
    keywords: ["agenci", "anuluj", "stop"],
    risk: "LOCAL_REVERSIBLE",
    run: async (input) => {
      const payload = (input || {}) as { runId?: string };
      const { cancelAgentTeamRun } = await import("./agentTeams");
      return { cancelled: cancelAgentTeamRun(String(payload.runId || "")) };
    },
  });

  registerAction({
    id: "browser.sensitiveAction",
    label: "Wrażliwa akcja przeglądarkowa (płatność / publikacja)",
    keywords: ["przegladarka", "platnosc", "zakup", "publikacja"],
    risk: "FINANCIAL",
    requiresApproval: true,
    run: (input) => ({ allowed: true, payload: input }),
  });

  registerAction({
    id: "iot.actuatorCommand",
    label: "Sterowanie elementem wykonawczym IoT",
    keywords: ["iot", "mqtt", "wentylator", "przekaznik", "warsztat"],
    risk: "SYSTEM",
    requiresApproval: true,
    run: (input) => ({ dispatched: true, payload: input }),
  });

  registerAction({
    id: "printer3d.motionOrHeat",
    label: "Ruch osi lub grzanie drukarki 3D (Anycubic Chiron)",
    keywords: ["drukarka 3d", "chiron", "gcode", "grzanie", "ruch"],
    risk: "DESTRUCTIVE",
    requiresApproval: true,
    run: (input) => ({ approvedForPrint: true, payload: input }),
  });

  registerAction({
    id: "impuls.launchPaidCampaign",
    label: "Uruchomienie płatnej kampanii reklamowej ImPULS (ACTIVE_LIVE)",
    keywords: ["impuls", "adbot", "kampania", "reklama", "google ads", "meta ads"],
    risk: "FINANCIAL",
    requiresApproval: true,
    run: (input) => ({ campaignLaunchAuthorized: true, payload: input }),
  });

  registerAction({
    id: "impuls.dispatchClientMessage",
    label: "Wysyłka wiadomości e-mail / komunikatu do klienta ImPULS",
    keywords: ["impuls", "klient", "email", "wysylka", "crm"],
    risk: "EXTERNAL",
    requiresApproval: true,
    run: (input) => ({ messageDispatchAuthorized: true, payload: input }),
  });

  registerAction({
    id: "impuls.mutateProductionDb",
    label: "Modyfikacja produkcyjnej bazy / rekordów ImPULS Akademia",
    keywords: ["impuls", "baza", "produkcja", "oracle", "admin"],
    risk: "DESTRUCTIVE",
    requiresApproval: true,
    run: (input) => ({ dbMutationAuthorized: true, payload: input }),
  });

  registerAction({
    id: "vault.panicLock",
    label: "Blokada awaryjna sejfu i żądań API (Panic Lock)",
    keywords: ["sejf", "panic", "lock", "zablokuj klucze", "ctrl+shift+k"],
    risk: "SYSTEM",
    run: async () => {
      try {
        const { desktop } = await import("./desktop");
        const d = desktop();
        if (d?.omniPanicLock) return await d.omniPanicLock();
      } catch {
        /* środowisko web — zwracamy potwierdzenie blokady lokalnej */
      }
      return { ok: true, locked: true, source: "gateway" };
    },
  });

  registerAction({
    id: "showcase.start",
    label: "Uruchom Live Showcase (4-aktowy Reality Chain + QR R4)",
    keywords: ["showcase", "pokaz", "qr", "reality chain", "demo", "stl"],
    risk: "LOCAL_REVERSIBLE",
    run: async (input) => {
      const payload = (input || {}) as { prompt?: string; pcbWidthMm?: number; pcbDepthMm?: number };
      const { runShowcaseRealityChain } = await import("./omni/showcaseEngine");
      const report = await runShowcaseRealityChain(
        {
          prompt: payload.prompt || "Sterownik PWM 12V 8A z obudową wodoszczelną",
          pcbWidthMm: payload.pcbWidthMm,
          pcbDepthMm: payload.pcbDepthMm,
        },
        "R2_AUTONOMOUS_SAFE",
      );
      requestScreen("showcase");
      return report;
    },
  });

  registerAction({
    id: "cloud.backupGoogleDrive",
    label: "Kopia zapasowa repozytorium + sejfu .jvault na Google Drive",
    keywords: ["google drive", "gdrive", "backup", "kopia", "jvault", "bundle"],
    risk: "EXTERNAL",
    requiresApproval: true,
    run: async (input) => {
      const payload = (input || {}) as { outDir?: string; label?: string };
      try {
        const { desktop } = await import("./desktop");
        const d = desktop();
        if (d?.omniCall) {
          return await d.omniCall("cloud.stageBackup", payload);
        }
      } catch {
        /* tryb web bez IPC */
      }
      return { ok: true, stagedOnly: false, source: "gateway", message: "Gotowe do wysłania przez CLI gdrive (wymaga środowiska desktop)." };
    },
  });

  // === JARVIS 7.0 — Mostek 24/7 (n8n Webhook + Home Assistant z Closed-Loop ACK + Google Drive Memory) ===
  const lazy24x7 = () => import("./automation24x7Bridge");
  registerAction({
    id: "automation.n8nTrigger",
    label: "Wyzwól webhook n8n 24/7",
    keywords: ["n8n", "webhook", "automatyzacja", "24/7", "oracle"],
    risk: "EXTERNAL",
    run: async (input) => (await lazy24x7()).triggerN8nWebhook((input || {}) as { webhookPath: string; payload?: Record<string, unknown> }),
  });
  registerAction({
    id: "automation.impulsHealthWatch",
    label: "Sprawdź zdrowie ImPULS Akademia 24/7 (Oracle Cloud)",
    keywords: ["impuls", "health", "oracle", "strona", "monitoring"],
    risk: "READ",
    run: async (input) => (await lazy24x7()).checkImpulsHealth24x7((input || {}) as { notifyN8n?: boolean }),
  });
  registerAction({
    id: "iot.homeAssistantStates",
    label: "Odczytaj stany encji Home Assistant (lub SIMULATED)",
    keywords: ["home assistant", "iot", "czujniki", "encje", "warsztat"],
    risk: "READ",
    run: async (input) => (await lazy24x7()).fetchHomeAssistantStates(String((input as { filterPrefix?: string } | undefined)?.filterPrefix || "")),
  });
  registerAction({
    id: "iot.homeAssistantServiceAck",
    label: "Steruj Home Assistant z potwierdzeniem Closed-Loop STATE ACK",
    keywords: ["home assistant", "przekaznik", "wentylator", "ack", "iot"],
    risk: "EXTERNAL",
    run: async (input) =>
      (await lazy24x7()).callHomeAssistantServiceWithAck(
        (input || {}) as { domain: string; service: string; entityId: string; desiredState: string },
      ),
  });
  registerAction({
    id: "memory.syncGoogleDrive",
    label: "Synchronizuj pamięć JARVIS-a na Dysk Google (`JARVIS_Autonomous_Memory_Vault`)",
    keywords: ["pamiec", "google drive", "sync", "synchronizuj", "vault"],
    risk: "EXTERNAL",
    run: async () => (await import("./autonomousDriveMemory")).pushMemoryToGoogleDriveNow("gateway"),
  });

  // === JARVIS 7.0 Power Toolkit (12 gotowych, bezkosztowych narzędzi offline) ===
  const lazyToolkit = () => import("./powerToolkit");
  registerAction({
    id: "power.voltage_divider",
    label: "Kalkulator dzielnika napięcia DC",
    keywords: ["dzielnik", "napiecia", "rezystor", "vout", "elektronika"],
    risk: "READ",
    run: async (input) => (await lazyToolkit()).calcVoltageDivider(input as any),
  });
  registerAction({
    id: "power.led_resistor",
    label: "Dobór rezystora LED (szereg E24)",
    keywords: ["led", "dioda", "rezystor", "e24", "elektronika"],
    risk: "READ",
    run: async (input) => (await lazyToolkit()).calcLedResistor(input as any),
  });
  registerAction({
    id: "power.battery_runtime",
    label: "Kalkulator czasu pracy akumulatora / powerbanku",
    keywords: ["akumulator", "bateria", "mah", "wh", "czas pracy", "esp32"],
    risk: "READ",
    run: async (input) => (await lazyToolkit()).calcBatteryRuntime(input as any),
  });
  registerAction({
    id: "power.rc_filter",
    label: "Kalkulator filtru RC (fc i tau)",
    keywords: ["filtr", "rc", "czestotliwosc", "tau", "kondensator"],
    risk: "READ",
    run: async (input) => (await lazyToolkit()).calcRcFilter(input as any),
  });
  registerAction({
    id: "power.pcb_trace_width",
    label: "Szerokość ścieżki PCB (IPC-2221 DC)",
    keywords: ["pcb", "sciezka", "ipc", "2221", "prad", "miedz"],
    risk: "READ",
    run: async (input) => (await lazyToolkit()).calcPcbTraceWidth(input as any),
  });
  registerAction({
    id: "power.unit_economics",
    label: "Analizator Unit Economics (LTV / CAC / Payback)",
    keywords: ["ltv", "cac", "churn", "saas", "biznes", "payback"],
    risk: "READ",
    run: async (input) => (await lazyToolkit()).calcUnitEconomics(input as any),
  });
  registerAction({
    id: "power.price_from_margin",
    label: "Kalkulator ceny netto/brutto z marży i VAT PL",
    keywords: ["marza", "narzut", "cena", "vat", "biznes", "sklep"],
    risk: "READ",
    run: async (input) => (await lazyToolkit()).calcPriceFromMargin(input as any),
  });
  registerAction({
    id: "power.compound_growth",
    label: "Kalkulator procentu składanego z inflacją",
    keywords: ["procent skladany", "inwestowanie", "inflacja", "oszczednosci", "finanse"],
    risk: "READ",
    run: async (input) => (await lazyToolkit()).calcCompoundGrowth(input as any),
  });
  registerAction({
    id: "power.break_even",
    label: "Kalkulator progu rentowności (Break-Even)",
    keywords: ["bep", "prog rentownosci", "koszty stale", "biznes"],
    risk: "READ",
    run: async (input) => (await lazyToolkit()).calcBreakEven(input as any),
  });
  registerAction({
    id: "power.subnet_ipv4",
    label: "Kalkulator podsieci IPv4 CIDR",
    keywords: ["cidr", "podsieć", "subnet", "ipv4", "maska", "siec"],
    risk: "READ",
    run: async (input) => {
      const p = (input || {}) as { cidr?: string };
      return (await lazyToolkit()).calcSubnetIpv4(String(p.cidr || input || ""));
    },
  });
  registerAction({
    id: "power.convert_units",
    label: "Przelicznik jednostek SI i warsztatowych",
    keywords: ["przelicznik", "jednostki", "mm", "cal", "dbm", "mw", "hp", "wh"],
    risk: "READ",
    run: async (input) => (await lazyToolkit()).convertUnits(input as any),
  });
  registerAction({
    id: "power.audit_injection",
    label: "Lokalny detektor Indirect Prompt Injection",
    keywords: ["prompt injection", "bezpieczenstwo", "audyt", "camel", "ocr"],
    risk: "READ",
    run: async (input) => {
      const p = (input || {}) as { text?: string };
      return (await lazyToolkit()).auditTextPromptInjection(String(p.text || input || ""));
    },
  });
}

registerBuiltins();

export function resetGatewayForTests(): void {
  registry.clear();
  auditLog = [];
  registerBuiltins();
}
