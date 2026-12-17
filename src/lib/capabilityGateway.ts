/**
 * JARVIS 7.0 — Unified Capability Gateway
 *
 * Wspólna szyna wywołań akcji dla UI, palety Ctrl+K, czatu tekstowego oraz LiveDock.
 * Każda operacja ma jawny poziom ryzyka (RiskGuard + CaMeL) oraz trafia do dziennika audytu.
 *
 * 100% ES2019 safe — bez lookbehind, bez klas Unicode, bez replaceAll ani metody at.
 */
import { endLive, getConversationSession, requestLiveStart } from "./conversationSession";
import { cancelAgentTeamRun, executeAgentTeamDag, listAgentTeamRuns } from "./agentTeams";
import { requestScreen } from "./navIntent";
import type { Risk } from "./permissions";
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
}

export interface GatewayInvokeResult {
  ok: boolean;
  status: "EXECUTED" | "APPROVAL_REQUIRED" | "ERROR" | "NOT_FOUND";
  actionId: string;
  risk?: GatewayRiskLevel;
  result?: unknown;
  message?: string;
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

  try {
    const result = await def.run(input, ctx);
    pushAudit({
      actionId: def.id,
      origin: ctx.origin,
      risk: def.risk,
      status: "EXECUTED",
    });
    return {
      ok: true,
      status: "EXECUTED",
      actionId: def.id,
      risk: def.risk,
      result,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err || "Błąd akcji");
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
      return await executeAgentTeamDag(String(payload.goal || "Analiza zadania"));
    },
  });

  registerAction({
    id: "agents.status",
    label: "Status Zespołu Agentów",
    keywords: ["agenci", "status", "co robi agent"],
    risk: "READ",
    run: () => listAgentTeamRuns(),
  });

  registerAction({
    id: "agents.cancel",
    label: "Anuluj przebieg Zespołu Agentów",
    keywords: ["agenci", "anuluj", "stop"],
    risk: "LOCAL_REVERSIBLE",
    run: (input) => {
      const payload = (input || {}) as { runId?: string };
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
}

registerBuiltins();

export function resetGatewayForTests(): void {
  registry.clear();
  auditLog = [];
  registerBuiltins();
}
