import { store, uid } from "./store";
import { fetchTimeout } from "./http";
import { openService, call, sms, navigate, smartHome, openUrl, openCompose } from "./deviceControl";
import {
  saGetUiTree, saTapById, saType, saScroll, saBack, saTap, saGlobal, saOpenApp, saOpenSettings,
  saReadSms, saControlVolume, saToggleFlashlight, saSearchOnPhone, saSetBackgroundMode, systemActionsAvailable,
} from "./systemActions";
import { answerProjectQuestion, type KnowledgeIndex } from "./projectKnowledge";
import { captureContextSnapshot, saveCachedFix } from "./contextSnapshotBuffer";
import { requestScreen, resolveScreen, SCREENS } from "./navIntent";
import { invokeAction } from "./capabilityGateway";
import {
  completeToolExecution,
  failToolExecution,
  markToolUnavailable,
  startToolExecution,
  updateToolExecution,
} from "./toolStatusStore";
import { financeSummaryText, FINANCE_STATUSES, applyPayment, financeKpis } from "./finance";
import { calibrationSummary, calibrationText, explainLearning } from "./predictionLedger";
import { recommendBrain } from "./brainAdvisor";
import type { FinanceProject, FinanceStatus } from "../types";
import { getWeather } from "./weather";
import { scheduleReminder, scheduleTimer } from "./notifications";
import { addEvent, listUpcoming } from "./deviceCalendar";
import { callContact, textContact } from "./deviceContacts";
import {
  requestConsent,
  emitStep,
  audit,
  captureUndo,
  peekUndoHead,
  markTurnTainted,
  riskOf,
  unlockFullOwnerAutonomy,
  getAutonomyProfile,
  setAutonomyProfile,
  isUnrestrictedAutonomyActive,
  type AutonomyProfile,
} from "./permissions";
import { sanitizeUntrustedScreenContent, type UntrustedScreenSource } from "./computerUseShield";
import { logError } from "./errorLog";
import { formatAgentErrorRecovery } from "./errorDoctor";
import { deriveMemoryKey, forgetMemoryByQuery, rememberFact, rememberForever } from "./memory";
import { runAutomation } from "./n8n";
import { getCrypto, getRate } from "./markets";
import { buildGrowthContext } from "./growthContext";
import { safeCalc } from "./calc";
import { openSalesOs, syncFromSalesOs, salesOsStatsText, pushLeadsToSalesOs, salesOsConfigured, outreachViaSalesOs, flushSalesOsOutreach, leadToOutreachInput, pushLeadStatusToSalesOs } from "./salesOs";
import { callNowList, followUpsDue, followUpMessage, pipelineForecast, openLabel } from "./salesEngine";
import { syncSalesTasks, autoPlanSummary } from "./autoPlan";
import {
  isDesktop, desktop,
  launchApp, openOnPc, powerPc, volumePc, mediaPc, typeText, clickOnPc, activeWindowOnPc,
  hotkey as desktopHotkey, moveCursorOnPc, mouseActionOnPc, scrollOnPc, dragOnPc, listWindowsOnPc, focusWindowOnPc,
  queryUiTreeOnPc, diagnoseDesktopOnPc, getHardwareHealth, listAudioDevices, switchAudioDevice, optimizeHeadsetAudio,
  listLocalFilesOnPc, searchLocalFilesOnPc, manageWindowOnPc, switchWorkspaceOnPc, inspectDesktopScreenOnPc,
  readClipboardOnPc, writeClipboardOnPc, runTmuxOnPc,
  listMonitorsOnPc, arrangeWindowsOnPc, DESKTOP_WINDOW_ACTIONS, DESKTOP_WINDOW_LAYOUTS,
  listInstalledAppsOnPc, readLocalFileOnPc, writeLocalFileOnPc, manageLocalPathOnPc,
  controlDisplayOnPc, manageProcessesOnPc, getNetworkStatusOnPc, screenOcrOnPc, runSafeCommandOnPc,
  readLocalDocOnPc, convertLocalDocOnPc, convertLocalMediaOnPc, getWorkstationProfileOnPc, getSecurityStatusOnPc,
  type DesktopWindowAction, type DesktopWindowLayout,
} from "./desktop";
import {
  cancelAutonomousTask,
  describeTaskForVoice,
  getAutonomousTask,
  listAutonomousTasks,
  pauseAutonomousTask,
  resumeAutonomousTask,
  startAutonomousTask,
} from "./autonomousTasks";
import type { ImpulsCrmStage, ImpulsPaymentStatus } from "./impulsManager";
import type { ImpulsBiRoleId } from "./impulsIntelligence";
import type { CuriosityCategory } from "./companionKnowledge";
import { recordToolInvocation } from "./workflowRecorder";
import { PROVIDER_LIST, PROVIDERS } from "./providers/registry";
import { keyList, primaryKey } from "./keys";
import { applyBrainMode, BRAIN_MODES, type BrainModeId } from "./brainModes";
import { recallEntities, worldSummary, getWorld } from "./worldModel";
import { topPredictions } from "./predict";
import { buildChiefBriefing, formatBriefing } from "./chiefOfStaff";
import {
  addLifePromise,
  addProofVictory,
  computeCharacterProfile,
  loadLifeCompass,
  normalizePillar,
  upsertTodayRitual,
} from "./lifeCompass";
import { noteToolResult, formatEnvelope, makeEnvelope, statusOfToolOutput, type ToolEnvelope, type TruthStatus } from "./voiceTruth";
import type { ProviderId } from "./providers/types";
import type { Citation, Settings, LeadStatus } from "../types";

// Izolowany zakres pojedynczej tury (eliminuje wyścig globalnych citationBuffer/cachedFacts między głosem a czatem).
export interface TurnExecutionScope {
  turnId: string;
  citations: Citation[];
  memoryFacts?: Array<{ id: string; key: string; value: string; projectId?: string }>;
  tainted: boolean;
  taintSources: string[];
  injectionDetected: boolean;
  confirmedUserTokens: Set<string>;
}

const turnScopeStack: TurnExecutionScope[] = [];

export function createTurnExecutionScope(turnId = `turn_${Date.now().toString(36)}`): TurnExecutionScope {
  return {
    turnId,
    citations: [],
    tainted: false,
    taintSources: [],
    injectionDetected: false,
    confirmedUserTokens: new Set<string>(),
  };
}

export function getActiveTurnScope(): TurnExecutionScope | null {
  return turnScopeStack.length > 0 ? turnScopeStack[turnScopeStack.length - 1] : null;
}

export async function runWithTurnScope<T>(scope: TurnExecutionScope, fn: () => Promise<T>): Promise<T> {
  turnScopeStack.push(scope);
  try {
    return await fn();
  } finally {
    const idx = turnScopeStack.lastIndexOf(scope);
    if (idx >= 0) turnScopeStack.splice(idx, 1);
  }
}

// Bufor cytatów z ostatniego zapytania (research). Resetowany per wywołanie w brain.ts (z izolacją w TurnExecutionScope).
let citationBuffer: Citation[] = [];
export function pushCitation(c: Citation) {
  const scope = getActiveTurnScope();
  if (scope) {
    scope.citations.push(c);
  } else {
    citationBuffer.push(c);
  }
}
export function resetCitations() {
  const scope = getActiveTurnScope();
  if (scope) {
    scope.citations = [];
  } else {
    citationBuffer = [];
  }
}
export function getCitations(): Citation[] {
  const scope = getActiveTurnScope();
  return (scope ? scope.citations : citationBuffer).slice(0, 8);
}

// Definicja narzędzia w formacie Claude Messages API + lokalny wykonawca.
export interface ToolDef {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export type Executor = (input: any) => Promise<string> | string;

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});

const str = (description: string) => ({ type: "string", description });
const num = (description: string) => ({ type: "number", description });

// --- Rejestr narzędzi: definicja + wykonawca w jednym miejscu ---

interface Tool {
  def: ToolDef;
  run: Executor;
}

const tools: Tool[] = [
  {
    def: {
      name: "forge_capture_fix",
      description: "Natychmiast zapisz zgłoszenie do poprawy (/fix / do poprawy) wraz z contextSnapshot (widok, commit, ostatnie 25 błędów) w SQLite i FORGE_BACKLOG.md (< 50 ms, 0 tokenów).",
      input_schema: obj(
        {
          description: str("Opis problemu lub ulepszenia do poprawy"),
          snapshot: { type: "object", description: "Opcjonalny contextSnapshot" },
        },
        ["description"],
      ),
    },
    run: ({ description, snapshot }) => {
      const desc = String(description || "").trim();
      const snap = (snapshot && typeof snapshot === "object" ? snapshot : captureContextSnapshot()) as ReturnType<typeof captureContextSnapshot>;
      const saved = saveCachedFix(desc, snap);
      const d = desktop();
      if (d?.omniCall) {
        void d.omniCall("forge.captureFix", { title: saved.title, description: desc, snapshot: snap }).catch(() => {});
      }
      return `Zapisano do poprawy (#${saved.id.slice(-6)}, widok: ${snap.activeView}, błędów: ${snap.recentErrors.length}): ${saved.title}`;
    },
  },
  {
    def: {
      name: "aether_point_at",
      description: "Odnajduje element na ekranie (Firefox / AT-SPI2 / DOM) i wskazuje go palcem przez AetherDesktopCompanion BEZ klikania.",
      input_schema: obj(
        {
          query: str("Opis lub tekst elementu do wskazania, np. 'link Dokumentacja'"),
          optInVision: { type: "boolean", description: "Opcjonalny lokalny OCR RAM (domyślnie false)" },
        },
        ["query"],
      ),
    },
    run: async ({ query, optInVision }) => {
      const d = desktop() as unknown as {
        aetherCompanion?: {
          locateAndPoint: (q: string, opts?: Record<string, unknown>) => Promise<{
            found: boolean;
            clicked: boolean;
            ambiguous?: boolean;
            level?: number;
            source?: string;
            label?: string;
            reason?: string;
          }>;
        };
      } | null;
      if (!d?.aetherCompanion?.locateAndPoint) {
        requestScreen("aether");
        return `Otwarto AETHER Omniverse (wskazanie „${String(query || "")}” wymaga aplikacji desktopowej z nakładką X11/AT-SPI2).`;
      }
      const res = await d.aetherCompanion.locateAndPoint(String(query || ""), { optInVision: optInVision === true });
      if (!res.found) return `Nie znaleziono elementu „${String(query || "")}”: ${res.reason || "brak danych"}. (clicked=false)`;
      if (res.ambiguous) return `Znaleziono kilka pasujących elementów dla „${String(query || "")}” — doprecyzuj, który wskazać. (clicked=false)`;
      return `Wskazano „${res.label || query}” (poziom ${res.level}, źródło: ${res.source}, clicked=${String(res.clicked)}).`;
    },
  },
  {
    def: {
      name: "aether_reality_bridge",
      description: "Komenda Reality Bridge („Zróbmy to”) — deterministycznie generuje z TechnicalSceneGraph: BOM, netlistę połączeń, punkty pomiarowe, testy oraz szkic Mission Control.",
      input_schema: obj({
        variant: { type: "string", description: "Opcjonalnie 'valid' lub 'faulty'" },
      }),
    },
    run: async ({ variant }) => {
      const v = String(variant || "") === "faulty" ? "faulty" : "valid";
      const { buildRealityBridgePackage, createPwmDemoGraph } = await import("./aether/technicalSceneGraph");
      const pkg = buildRealityBridgePackage(createPwmDemoGraph(v));
      requestScreen("aether");
      return `Reality Bridge (${pkg.projectTitle}): status=${pkg.validation.status}, BOM=${pkg.bom.length} poz., netlista=${pkg.wiringNetlist.length} połączeń, MissionControl=${pkg.canSubmitToMissionControl ? "READY_FOR_REVIEW" : "BLOCKED_BY_TSG"}.`;
    },
  },
  {
    def: {
      name: "add_task",
      description: "Dodaj zadanie (Zadania Pro / styl Nozbe). Używaj, gdy użytkownik prosi o zapamiętanie czegoś do zrobienia. Możesz nadać priorytet (dzisiejszy fokus), przypisać do PROJEKTU po nazwie (utworzę go, jeśli nie istnieje), dodać kontekst (np. telefon, dom), osobę odpowiedzialną i powtarzalność.",
      input_schema: obj(
        {
          title: str("Treść zadania"),
          due: str("Termin ISO 8601 (opcjonalnie)"),
          project: str("Nazwa projektu (opcjonalnie) — utworzę, jeśli nie istnieje"),
          category: str("Kontekst/etykieta, np. telefon, dom, komputer (opcjonalnie)"),
          owner: str("Kto odpowiada (opcjonalnie)"),
          priority: { type: "boolean", description: "Priorytet — dzisiejszy fokus (opcjonalnie)" },
          repeat: { type: "string", enum: ["daily", "weekly", "monthly"], description: "Powtarzalność (opcjonalnie)" },
        },
        ["title"],
      ),
    },
    run: ({ title, due, project, category, owner, priority, repeat }) => {
      let projectId: string | undefined;
      if (project?.trim()) {
        const p = String(project).trim();
        const found = store.data.projects.find((x) => x.name.toLowerCase() === p.toLowerCase())
          || store.data.projects.find((x) => x.name.toLowerCase().includes(p.toLowerCase()));
        if (found) projectId = found.id;
        else { projectId = uid(); store.setData((d) => d.projects.unshift({ id: projectId!, name: p, instructions: "", createdAt: Date.now(), updatedAt: Date.now() })); }
      }
      store.setData((d) => d.tasks.unshift({ id: uid(), title, done: false, due, projectId, category: category?.trim() || undefined, owner: owner?.trim() || undefined, priority: !!priority, repeat: repeat as any, createdAt: Date.now() }));
      const extra = [project && `projekt ${project}`, priority && "priorytet", owner && `dla ${owner}`, due && `termin ${due}`].filter(Boolean).join(", ");
      return `Dodano zadanie: „${title}”${extra ? ` (${extra})` : ""}.`;
    },
  },
  {
    def: {
      name: "complete_task",
      description: "Oznacz zadanie jako wykonane. Dopasuj po fragmencie treści.",
      input_schema: obj({ query: str("Fragment treści zadania do oznaczenia jako zrobione") }, ["query"]),
    },
    run: ({ query }) => {
      let hit = "";
      store.setData((d) => {
        const t = d.tasks.find((x) => !x.done && x.title.toLowerCase().includes(query.toLowerCase()));
        if (t) {
          t.done = true;
          hit = t.title;
        }
      });
      return hit ? `Zadanie „${hit}” oznaczone jako wykonane.` : `Nie znalazłem aktywnego zadania pasującego do „${query}”.`;
    },
  },
  {
    def: {
      name: "list_tasks",
      description: "Wypisz aktualne zadania (aktywne i wykonane).",
      input_schema: obj({}),
    },
    run: () => {
      const { tasks } = store.data;
      if (!tasks.length) return "Lista zadań jest pusta.";
      return tasks
        .map((t) => `${t.done ? "✓" : "•"} ${t.title}${t.due ? ` (termin ${t.due})` : ""}`)
        .join("\n");
    },
  },
  {
    def: {
      name: "add_note",
      description: "Zapisz notatkę.",
      input_schema: obj({ text: str("Treść notatki") }, ["text"]),
    },
    run: ({ text }) => {
      store.setData((d) => d.notes.unshift({ id: uid(), text, createdAt: Date.now() }));
      return "Notatka zapisana.";
    },
  },
  {
    def: {
      name: "list_notes",
      description: "Wypisz zapisane notatki.",
      input_schema: obj({}),
    },
    run: () => {
      const { notes } = store.data;
      return notes.length ? notes.map((n) => `• ${n.text}`).join("\n") : "Brak notatek.";
    },
  },
  {
    def: {
      name: "add_reminder",
      description: "Ustaw przypomnienie na konkretny moment.",
      input_schema: obj(
        { text: str("Treść przypomnienia"), at: str("Data i godzina w ISO 8601") },
        ["text", "at"],
      ),
    },
    run: ({ text, at }) => {
      const reminder = { id: uid(), text, at, fired: false, createdAt: Date.now() };
      store.setData((d) => d.reminders.unshift(reminder));
      void scheduleReminder(reminder);
      return `Przypomnienie ustawione na ${at}: „${text}”.`;
    },
  },
  {
    def: {
      name: "add_shopping_item",
      description: "Dodaj pozycję do listy zakupów.",
      input_schema: obj({ name: str("Nazwa produktu"), qty: str("Ilość (opcjonalnie)") }, ["name"]),
    },
    run: ({ name, qty }) => {
      store.setData((d) => d.shopping.unshift({ id: uid(), name, qty, done: false, createdAt: Date.now() }));
      return `Dodano do zakupów: ${qty ? `${qty} ` : ""}${name}.`;
    },
  },
  {
    def: {
      name: "list_shopping",
      description: "Wypisz listę zakupów.",
      input_schema: obj({}),
    },
    run: () => {
      const { shopping } = store.data;
      return shopping.length
        ? shopping.map((s) => `${s.done ? "✓" : "•"} ${s.qty ? `${s.qty} ` : ""}${s.name}`).join("\n")
        : "Lista zakupów jest pusta.";
    },
  },
  {
    def: {
      name: "add_calendar_event",
      description: "Dodaj wydarzenie do kalendarza.",
      input_schema: obj(
        {
          title: str("Tytuł wydarzenia"),
          start: str("Początek w ISO 8601"),
          end: str("Koniec w ISO 8601 (opcjonalnie)"),
          location: str("Miejsce (opcjonalnie)"),
        },
        ["title", "start"],
      ),
    },
    run: ({ title, start, end, location }) => addEvent(title, start, end, location),
  },
  {
    def: {
      name: "list_calendar",
      description: "Wypisz nadchodzące wydarzenia z kalendarza (na telefonie najbliższe 7 dni).",
      input_schema: obj({}),
    },
    run: () => listUpcoming(7),
  },
  {
    def: {
      name: "call_contact",
      description: "Zadzwoń do osoby z listy kontaktów telefonu (po imieniu/nazwisku).",
      input_schema: obj({ name: str("Imię lub nazwa kontaktu") }, ["name"]),
    },
    run: ({ name }) => callContact(name),
  },
  {
    def: {
      name: "text_contact",
      description: "Wyślij SMS do osoby z kontaktów telefonu (po imieniu/nazwisku).",
      input_schema: obj({ name: str("Imię lub nazwa kontaktu"), body: str("Treść (opcjonalnie)") }, ["name"]),
    },
    run: ({ name, body }) => textContact(name, body),
  },
  {
    def: {
      name: "add_journal_entry",
      description:
        "Dopisz wpis do osobistego DZIENNIKA użytkownika (jego prywatne przemyślenia, refleksje, wspomnienia, np. gdy mówi: zapisz w dzienniku, że...). To NIE to samo co notatka czy zadanie. Dodaj zwięzły tytuł i treść; opcjonalnie tagi.",
      input_schema: obj(
        { title: str("Krótki tytuł wpisu"), body: str("Treść przemyślenia"), tags: str("Tagi po przecinku (opcjonalnie)") },
        ["body"],
      ),
    },
    run: ({ title, body, tags }) => {
      const t = (tags || "").split(",").map((x: string) => x.trim().toLowerCase()).filter(Boolean).slice(0, 10);
      const now = Date.now();
      store.setData((d) =>
        d.journal.unshift({ id: uid(), title: (title || "").trim(), body: String(body).trim(), tags: t, createdAt: now, updatedAt: now }),
      );
      return `Zapisałem w Twoim dzienniku${title ? `: „${title}"` : ""}.`;
    },
  },
  {
    def: {
      name: "save_life_victory",
      description:
        "Zapisz realne zwycięstwo, przełamanie oporu, akt odwagi, dotrzymaną obietnicę lub wdzięczność użytkownika do Skarbca Zwycięstw (Anioł Stróż przypomni mu ten prawdziwy dowód siły w cięższym dniu).",
      input_schema: obj(
        {
          text: str("Krótki, prawdziwy opis zwycięstwa lub dowodu siły"),
          pillar: str("Filar charakteru: prawda | odwaga | slownosc | spokoj | energia | bliskosc | sens (opcjonalnie)"),
        },
        ["text"],
      ),
    },
    run: ({ text, pillar }) => {
      addProofVictory(String(text || ""), normalizePillar(pillar), "jarvis");
      return `Zapisałem to w Twoim Skarbcu Zwycięstw: „${String(text || "").trim()}”. Przypomnę Ci ten dowód, gdy kiedyś zwątpisz.`;
    },
  },
  {
    def: {
      name: "save_life_promise",
      description:
        "Dodaj nową osobistą obietnicę użytkownika do Przymierza ze Sobą (np. gdy mówi: obiecuję sobie codziennie..., pilnuj żebym...).",
      input_schema: obj(
        {
          title: str("Treść małej, konkretnej obietnicy sobie"),
          pillar: str("Filar: prawda | odwaga | slownosc | spokoj | energia | bliskosc | sens (opcjonalnie)"),
          why: str("Dlaczego ta obietnica jest ważna (opcjonalnie)"),
        },
        ["title"],
      ),
    },
    run: ({ title, pillar, why }) => {
      addLifePromise(String(title || ""), normalizePillar(pillar), why ? String(why) : undefined);
      return `Dopisałem do Twojego Przymierza ze Sobą: „${String(title || "").trim()}”. Będę Ci o niej życzliwie przypominać.`;
    },
  },
  {
    def: {
      name: "life_compass_checkin",
      description:
        "Zapisz dzisiejszą poranną intencję albo wieczorną refleksję (z czego jesteś dumny / wdzięczny / lekcja na jutro) LUB odczytaj aktualny stan Kompasu Życia i 7 filarów charakteru.",
      input_schema: obj({
        morningIntention: str("Poranna intencja na dziś (opcjonalnie)"),
        kindnessAct: str("Drobny akt dobra na dziś (opcjonalnie)"),
        eveningProud: str("Jedna rzecz, z której użytkownik jest dziś dumny (opcjonalnie)"),
        eveningGrateful: str("Jedna wdzięczność z dzisiaj (opcjonalnie)"),
        eveningLesson: str("Jedna spokojna lekcja na jutro (opcjonalnie)"),
      }),
    },
    run: ({ morningIntention, kindnessAct, eveningProud, eveningGrateful, eveningLesson }) => {
      const hasPatch = Boolean(morningIntention || kindnessAct || eveningProud || eveningGrateful || eveningLesson);
      if (hasPatch) {
        upsertTodayRitual({
          ...(morningIntention ? { morningIntention: String(morningIntention) } : {}),
          ...(kindnessAct ? { kindnessAct: String(kindnessAct) } : {}),
          ...(eveningProud ? { eveningProud: String(eveningProud) } : {}),
          ...(eveningGrateful ? { eveningGrateful: String(eveningGrateful) } : {}),
          ...(eveningLesson ? { eveningLesson: String(eveningLesson) } : {}),
        });
        if (eveningProud) {
          addProofVictory(String(eveningProud), "prawda", "ritual");
        }
        return "Zapisane w Twoim Kompasie Życia na dziś.";
      }
      const state = loadLifeCompass();
      const prof = computeCharacterProfile(state, {
        completedTasks: store.data.tasks.filter((t) => t.done).length,
        journalEntries: store.data.journal.length,
      });
      return [
        `Kompas Życia — wynik charakteru: ${prof.overallScore}/100 (najmocniejszy: ${prof.strongest.label} ${prof.strongest.score}/100; do czułej uwagi: ${prof.needsCare.label} ${prof.needsCare.score}/100).`,
        `Dotrzymane obietnice: ${prof.keptTotal}, powroty na kurs: ${prof.comebacksTotal}, dowody w Skarbcu Zwycięstw: ${prof.proofCount}.`,
        state.northStar ? `Gwiazda Północna: ${state.northStar}` : "Gwiazda Północna jeszcze nieustawiona.",
      ].join(" ");
    },
  },
  {
    def: {
      name: "calculate",
      description: "Policz wyrażenie matematyczne (np. '23*1.23+10', '15% z 240'). Zwróć wynik.",
      input_schema: obj({ expression: str("Wyrażenie do obliczenia") }, ["expression"]),
    },
    run: ({ expression }) => {
      const raw = String(expression || "");
      // „15% z 240" → 240*0.15
      const pct = raw.match(/([\d.,]+)\s*%\s*(?:z|of)\s*([\d.,]+)/i);
      const expr = pct ? `${pct[2]}*${pct[1]}/100` : raw;
      const clean = expr.replace(/,/g, ".").replace(/[^0-9+\-*/().%\s]/g, "");
      if (!clean.trim()) return "Podaj wyrażenie liczbowe.";
      const val = safeCalc(clean); // parser zamiast Function() — bez ryzyka wykonania kodu
      if (val === null) return "Błędne wyrażenie.";
      return `${raw} = ${Math.round(val * 1e6) / 1e6}`;
    },
  },
  {
    def: {
      name: "open_url",
      description: "Otwórz dowolny adres URL/stronę w przeglądarce (lub aplikacji desktopowej).",
      input_schema: obj({ url: str("Adres, np. github.com lub https://...") }, ["url"]),
    },
    run: ({ url }) => openUrl(url),
  },
  {
    def: {
      name: "forget_fact",
      description: "Usuń zapamiętany fakt o użytkowniku po jego kluczu lub frazie naturalnej (również z pamięci na zawsze i Live Voice).",
      input_schema: obj({
        key: str("Klucz faktu lub temat do usunięcia"),
        query: str("Opcjonalna fraza naturalna do wyszukania i zapomnienia (np. 'mój stary adres', 'pies Burek')"),
      }),
    },
    run: ({ key, query }) => {
      const q = String(query || key || "").trim();
      if (!q) return "Nie podałeś, co mam zapomnieć.";
      const res = forgetMemoryByQuery(q);
      // Best-effort sync z lokalnym Live Voice (najpierw przez most Electrona z aktywnym tokenem).
      try {
        const d = desktop();
        if (d && typeof d.liveMemorySync === "function") {
          void d.liveMemorySync({ action: "forget", query: q }).catch(() => {});
        } else {
          const liveUrl = String(store.settings.liveVoiceUrl || "http://127.0.0.1:3230").replace(/\/+$/, "");
          const tok = String(store.settings.liveVoiceToken || "").trim();
          if (tok && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(liveUrl)) {
            void fetchTimeout(`${liveUrl}/api/memory/forget`, {
              method: "POST",
              headers: {
                "content-type": "application/json",
                "x-jarvis-token": tok,
              },
              body: JSON.stringify({ query: q }),
            }, 1500).catch(() => {});
          }
        }
      } catch {
        /* ignore */
      }
      if (res.totalRemoved > 0) {
        const preview = res.removedFacts
          .slice(0, 5)
          .map((f) => f.key)
          .join(", ");
        const extra = res.removedOpenLoops + res.removedLessons;
        return `🧹 Usunąłem z pamięci (${res.totalRemoved}): ${preview || "powiązane wpisy"}${extra > 0 ? ` (+${extra} otwartych wątków/lekcji)` : ""}.`;
      }
      return `Nie znalazłem w pamięci wpisu pasującego do „${q}".`;
    },
  },
  {
    def: {
      name: "remember_fact",
      description:
        "Zapamiętaj trwałą informację o użytkowniku lub jego preferencjach (np. ulubiona kawiarnia, adres, imię partnera). Ustaw forever=true dla pamięci na zawsze.",
      input_schema: obj({
        key: str("Krótki klucz, np. 'ulubiona_kawa' (opcjonalny — gdy puste, zostanie utworzony automatycznie)"),
        value: str("Wartość lub pełna treść do zapamiętania"),
        forever: { type: "boolean", description: "true = zapamiętaj na zawsze (najwyższy priorytet, nigdy nie wygasa)" },
      }, [
        "value",
      ]),
    },
    run: ({ key, value, forever }) => {
      const val = String(value || "").trim();
      if (!val) return "Brak treści do zapamiętania.";
      const k = String(key || "").trim() || deriveMemoryKey(val);
      const pid = store.settings.activeProjectId || undefined;
      if (forever === true) {
        const saved = rememberForever(k, val, { projectId: pid });
        try {
          void desktop()?.liveMemorySync?.({ action: "remember_forever", text: saved.value }).catch(() => {});
        } catch {
          /* ignore */
        }
        return `🔒 Zapamiętane na zawsze: ${saved.key} = ${saved.value}.`;
      }
      rememberFact(k, val, pid);
      return `Zapamiętane: ${k} = ${val}.`;
    },
  },
  {
    def: {
      name: "open_service",
      description:
        "Otwórz aplikację lub usługę (spotify, youtube, netflix, maps, google, gmail, whatsapp, messenger, instagram, facebook, tiktok, allegro, olx). Można podać zapytanie, np. wyszukanie utworu.",
      input_schema: obj({ service: str("Nazwa usługi"), query: str("Zapytanie/wyszukiwanie (opcjonalnie)") }, [
        "service",
      ]),
    },
    run: ({ service, query }) => openService(service, query),
  },
  {
    def: {
      name: "desktop_launch_app",
      description:
        "KOMPUTER (Windows/Linux): uruchom lokalny program. Podaj nazwę (np. notatnik, kalkulator, przeglądarka, pliki, chrome, firefox) lub ścieżkę. Uruchomienie procesu nie potwierdza otwarcia okna.",
      input_schema: obj({ app: str("Nazwa programu lub ścieżka") }, ["app"]),
    },
    run: ({ app }) => launchApp(app),
  },
  {
    def: {
      name: "desktop_open",
      description:
        "KOMPUTER (Ubuntu/Windows): otwórz plik, folder w $HOME (np. 'pobrane', 'pulpit', 'dokumenty', 'jarvis', '~/plik.pdf') lub adres URL w domyślnej aplikacji systemu.",
      input_schema: obj({ target: str("Ścieżka do pliku/folderu lub URL") }, ["target"]),
    },
    run: ({ target }) => openOnPc(target),
  },
  {
    def: {
      name: "desktop_power",
      description:
        "KOMPUTER (Ubuntu/Windows): akcja zasilania — lock (zablokuj), sleep (uśpij), restart (uruchom ponownie), shutdown (wyłącz), logoff (wyloguj). Wymaga potwierdzenia użytkownika.",
      input_schema: obj(
        { action: { type: "string", enum: ["lock", "sleep", "restart", "shutdown", "logoff"], description: "Akcja zasilania" } },
        ["action"],
      ),
    },
    run: ({ action }) => powerPc(action),
  },
  {
    def: {
      name: "desktop_volume",
      description:
        "KOMPUTER (Ubuntu/Windows): sprawdź lub zmień głośność systemu — get (sprawdź poziom %), up (głośniej), down (ciszej), mute (wycisz), unmute (odcisz), set (ustaw dokładny poziom 0-100%). Zwraca zweryfikowany stan po zmianie.",
      input_schema: obj(
        {
          action: { type: "string", enum: ["get", "up", "down", "mute", "unmute", "set"], description: "Akcja głośności" },
          percent: num("Docelowy poziom 0–100% (dla action='set') lub krok 5–30% (dla up/down)"),
        },
        ["action"],
      ),
    },
    run: ({ action, percent }) => volumePc(String(action || "get"), percent != null ? Number(percent) : undefined),
  },
  {
    def: {
      name: "desktop_media",
      description:
        "KOMPUTER (Ubuntu/Windows): sterowanie odtwarzaniem multimediów (Spotify, YouTube, odtwarzacz) — playpause, next, prev, stop. Działa globalnie, niezależnie od aktywnego okna.",
      input_schema: obj(
        { action: { type: "string", enum: ["playpause", "next", "prev", "stop"], description: "Akcja odtwarzania" } },
        ["action"],
      ),
    },
    run: ({ action }) => mediaPc(action),
  },
  {
    def: {
      name: "desktop_active_window",
      description: "Odczytaj tytuł aktualnie aktywnego okna w sesji Ubuntu (X11/Wayland AT-SPI2) lub Windows. Tytuł może zawierać prywatne dane, dlatego przed odczytem wymagana jest zgoda. Nie odczytuj go bez potrzeby.",
      input_schema: obj({}),
    },
    run: () => activeWindowOnPc(),
  },
  {
    def: {
      name: "desktop_click",
      description: "Kliknij lewym przyciskiem w aktualnie aktywnym oknie X11. Podaj współrzędne ekranu x/y ustalone po obejrzeniu aktualnego obrazu oraz fragment tytułu okna. Akcja wymaga każdorazowej zgody; zweryfikuj rezultat, bo sam klik nie dowodzi działania aplikacji.",
      input_schema: obj({ x: num("Współrzędna pozioma na ekranie"), y: num("Współrzędna pionowa na ekranie"), window: str("Fragment tytułu aktywnego okna") }, ["x", "y", "window"]),
    },
    run: ({ x, y, window }) => clickOnPc(x, y, window),
  },
  {
    def: {
      name: "desktop_type",
      description:
        "KOMPUTER (Ubuntu X11/Wayland + Windows, OMNI-PILOT UTF-8): wpisz dowolny tekst z polskimi znakami (np. 'Zażółć gęślą jaźń'). Opcjonalnie podaj 'window' (fragment tytułu okna) — JARVIS automatycznie przełączy okno przed pisaniem.",
      input_schema: obj({ text: str("Tekst do wpisania"), window: str("Fragment tytułu okna docelowego (opcjonalnie)") }, ["text"]),
    },
    run: ({ text, window }) => typeText(text, window),
  },
  {
    def: {
      name: "desktop_hotkey",
      description:
        "KOMPUTER (Ubuntu X11/Wayland + Windows, OMNI-PILOT): naciśnij skrót klawiszowy, np. 'ctrl+s', 'ctrl+a', 'ctrl+c', 'ctrl+shift+t', 'alt+tab', 'alt+f4', 'super'. Opcjonalnie podaj 'window' (fragment tytułu okna) — JARVIS przełączy fokus przed wysłaniem skrótu.",
      input_schema: obj({ combo: str("Skrót, np. ctrl+s"), window: str("Fragment tytułu okna (opcjonalnie)") }, ["combo"]),
    },
    run: ({ combo, window }) => desktopHotkey(combo, window),
  },
  {
    def: {
      name: "desktop_cursor_move",
      description:
        "OMNI-PILOT (Linux/Windows): płynnie przesuń kursor myszy — względnie (mode='relative', dx/dy), absolutnie (mode='absolute', x/y) lub do nazwanego punktu (mode='named', preset='center|top-left|top-right|bottom-left|bottom-right|topbar|dock').",
      input_schema: obj({
        mode: { type: "string", enum: ["relative", "absolute", "named"], description: "Tryb ruchu kursora" },
        dx: num("Przesunięcie poziome w px (dla relative)"),
        dy: num("Przesunięcie pionowe w px (dla relative)"),
        x: num("Docelowe X w px (dla absolute)"),
        y: num("Docelowe Y w px (dla absolute)"),
        preset: str("Nazwany punkt: center, top-left, top-right, bottom-left, bottom-right, topbar, dock"),
      }),
    },
    run: async (input) => (await moveCursorOnPc(input || {})).message,
  },
  {
    def: {
      name: "desktop_mouse_action",
      description:
        "OMNI-PILOT (Linux/Windows): wykonaj akcję myszy (click, double, right, middle) w bieżącym punkcie albo po płynnym najechaniu na współrzędne (x, y).",
      input_schema: obj({
        action: { type: "string", enum: ["click", "double", "right", "middle"], description: "Typ kliknięcia" },
        x: num("Opcjonalne docelowe X w px"),
        y: num("Opcjonalne docelowe Y w px"),
      }, ["action"]),
    },
    run: async (input) => (await mouseActionOnPc(input || {})).message,
  },
  {
    def: {
      name: "desktop_scroll",
      description: "OMNI-PILOT (Linux/Windows): przewiń zawartość pod kursorem w górę, w dół, w lewo lub w prawo.",
      input_schema: obj({
        direction: { type: "string", enum: ["up", "down", "left", "right"], description: "Kierunek przewijania" },
        amount: num("Liczba kroków (domyślnie 5)"),
      }, ["direction"]),
    },
    run: async ({ direction, amount }) => (await scrollOnPc(direction || "down", amount ?? 5)).message,
  },
  {
    def: {
      name: "desktop_drag",
      description: "OMNI-PILOT (Linux/Windows): przeciągnij element myszą z punktu (x1, y1) do punktu (x2, y2).",
      input_schema: obj({
        x1: num("Początkowe X w px"),
        y1: num("Początkowe Y w px"),
        x2: num("Docelowe X w px"),
        y2: num("Docelowe Y w px"),
      }, ["x1", "y1", "x2", "y2"]),
    },
    run: async ({ x1, y1, x2, y2 }) => (await dragOnPc(Number(x1), Number(y1), Number(x2), Number(y2))).message,
  },
  {
    def: {
      name: "desktop_windows_list",
      description: "OMNI-PILOT (Linux/Windows): pobierz listę aktualnie otwartych okien na pulpicie.",
      input_schema: obj({}),
    },
    run: async () => (await listWindowsOnPc()).message,
  },
  {
    def: {
      name: "desktop_window_focus",
      description: "OMNI-PILOT (Linux/Windows): przełącz fokus na otwarte okno pasujące do podanego fragmentu tytułu (np. 'Firefox', 'VS Code').",
      input_schema: obj({ query: str("Fragment nazwy okna") }, ["query"]),
    },
    run: async ({ query }) => (await focusWindowOnPc(query || "")).message,
  },
  {
    def: {
      name: "desktop_visual_locate",
      description:
        "OMNI-PILOT Visual Grounding (tylko odczyt): zrób zrzut ekranu, namierz wizyjnie element (ikona, przycisk, zakładka, pole) i wskaż go na podglądzie HUD bez klikania.",
      input_schema: obj({ target: str("Opis elementu na ekranie, np. 'ikona Firefox' lub 'przycisk Zapisz'") }, ["target"]),
    },
    run: async ({ target }) => {
      const { visualLocateAndAct } = await import("./omniPilot");
      return (await visualLocateAndAct(target || "", "locate")).text;
    },
  },
  {
    def: {
      name: "desktop_visual_act",
      description:
        "OMNI-PILOT Visual Grounding + RiskGuard: namierz element na ekranie po opisie i płynnie najedź (move) albo kliknij (click/double/right). Hasła i 2FA są twardo zablokowane; płatności i wysyłki wymagają potwierdzenia.",
      input_schema: obj({
        target: str("Opis elementu na ekranie"),
        action: { type: "string", enum: ["move", "click", "double", "right"], description: "Akcja po namierzeniu" },
      }, ["target", "action"]),
    },
    run: async ({ target, action }) => {
      const { visualLocateAndAct } = await import("./omniPilot");
      return (await visualLocateAndAct(target || "", action || "move")).text;
    },
  },
  {
    def: {
      name: "desktop_omni_task",
      description:
        "OMNI-PILOT Autopilot (Obserwuj → Zaplanuj → RiskGuard → Wykonaj → Zweryfikuj): wykonaj wielokrokowe zadanie na pulpicie użytkownika z podglądem HUD i awaryjnym Kill-Switchem Ctrl+Alt+X.",
      input_schema: obj({
        goal: str("Konkretny cel do wykonania na komputerze"),
        maxSteps: num("Maksymalna liczba kroków (1-12, domyślnie 6)"),
      }, ["goal"]),
    },
    run: async ({ goal, maxSteps }) => {
      const { runOmniAutonomousTask } = await import("./omniPilot");
      return (await runOmniAutonomousTask(goal || "", { maxSteps })).text;
    },
  },
  {
    def: {
      name: "desktop_ui_tree",
      description:
        "OMNI-FRONTIER Drzewo UI systemu (Linux AT-SPI2 / Windows UIA, <80 ms, 0 USD): odczytaj semantyczną listę klikalnych przycisków, pól i zakładek aktywnego okna z dokładnymi pikselami.",
      input_schema: obj({ maxNodes: num("Maksymalna liczba węzłów (domyślnie 120)") }),
    },
    run: async ({ maxNodes }) => {
      const res = await queryUiTreeOnPc(maxNodes ?? 120);
      if (res.ok) {
        const { recordDesktopUiTreeObservation } = await import("./omniPilot");
        recordDesktopUiTreeObservation({ windowTitle: res.windowTitle, nodes: res.nodes });
      }
      return res.message;
    },
  },
  {
    def: {
      name: "desktop_diagnose",
      description:
        "OMNI-FRONTIER Diagnostyka „Znajdź i Napraw” (read-only): sprawdź dźwięk, dysk, obciążenie CPU, otwarte porty, błędy journalctl oraz gotowość OMNI-PILOT / AT-SPI2 / Ollama i podaj komendy naprawcze.",
      input_schema: obj({}),
    },
    run: async () => (await diagnoseDesktopOnPc()).message,
  },
  {
    def: {
      name: "hardware_health",
      description:
        "KOMPUTER (telemetria sprzętu na żywo, read-only): odczytaj rzeczywiste parametry i kondycję sprzętu — model CPU, temperatury rdzeni, governor, RAM + ZRAM, konflikt vm.swappiness, GPU, typ dysku (USB/SSD), sieć i domyślne audio.",
      input_schema: obj({}),
    },
    run: async () => getHardwareHealth(),
  },
  {
    def: {
      name: "audio_switch",
      description:
        "KOMPUTER (Linux PipeWire/PulseAudio): wylistuj urządzenia audio/mikrofony (action='list'), przełącz domyślne wyjście (action='set_output') lub mikrofon (action='set_input'), albo automatycznie wyrównaj oba kanały na zestaw słuchawkowy USB/Bluetooth (np. Jabra Link 370) i odmutuj mikrofon (action='auto_headset' / 'heal_mic').",
      input_schema: obj(
        {
          action: { type: "string", enum: ["list", "set_output", "set_input", "auto_headset", "heal_mic"], description: "Akcja: list, set_output, set_input, auto_headset lub heal_mic" },
          target: str("Nazwa, fragment nazwy (np. 'jabra', 'pci', 'analog') lub ID urządzenia"),
        },
        ["action"],
      ),
    },
    run: async ({ action, target }) => {
      const a = String(action || "list").toLowerCase().trim();
      if (a === "list") return listAudioDevices();
      if (a === "auto_headset" || a === "heal_mic") return optimizeHeadsetAudio(target ? String(target) : undefined);
      const kind = a === "set_input" ? "source" : "sink";
      return switchAudioDevice(kind, String(target || ""));
    },
  },
  {
    def: {
      name: "desktop_files_list",
      description:
        "KOMPUTER (lokalny system plików Ubuntu/Linux, read-only): wylistuj foldery i pliki w $HOME lub katalogach użytkownika ('pobrane', 'dokumenty', 'pulpit', 'obrazy', 'jarvis', '~/podkatalog'). Używaj do pytań o lokalne Pobrane i foldery na komputerze (NIE do Dysku Google).",
      input_schema: obj({
        path: str("Ścieżka lub alias, np. 'pobrane', 'dokumenty', 'pulpit', '~' (domyślnie 'pobrane')"),
        onlyDirs: { type: "boolean", description: "true = pokaż same podfoldery" },
        pattern: str("Opcjonalny filtr nazwy"),
        sortBy: { type: "string", enum: ["name", "mtime"], description: "Sortowanie: name lub mtime (najnowsze)" },
        limit: num("Limit wpisów (domyślnie 80, max 200)"),
      }),
    },
    run: ({ path, onlyDirs, pattern, sortBy, limit }) =>
      listLocalFilesOnPc({
        path: path ? String(path) : "pobrane",
        onlyDirs: onlyDirs === true,
        pattern: pattern ? String(pattern) : undefined,
        sortBy: sortBy === "mtime" ? "mtime" : "name",
        limit: limit != null ? Number(limit) : undefined,
      }),
  },
  {
    def: {
      name: "desktop_files_search",
      description:
        "KOMPUTER (lokalny system plików Ubuntu/Linux, read-only): wyszukaj pliki lub foldery w $HOME lub podkatalogu (np. 'pobrane', '~'). Nigdy nie czyta plików sekretów ani kluczy.",
      input_schema: obj({
        query: str("Fragment nazwy pliku lub folderu"),
        path: str("Katalog startowy, np. '~', 'pobrane', 'dokumenty' (domyślnie '~')"),
        onlyDirs: { type: "boolean", description: "true = szukaj samych katalogów" },
        maxDepth: num("Głębokość skanowania 1–3 (domyślnie 3)"),
        limit: num("Maksymalna liczba wyników (domyślnie 25, max 50)"),
      }, ["query"]),
    },
    run: ({ query, path, onlyDirs, maxDepth, limit }) =>
      searchLocalFilesOnPc({
        query: String(query || ""),
        path: path ? String(path) : "~",
        onlyDirs: onlyDirs === true,
        maxDepth: maxDepth != null ? Number(maxDepth) : undefined,
        limit: limit != null ? Number(limit) : undefined,
      }),
  },
  {
    def: {
      name: "desktop_window_manage",
      description:
        "KOMPUTER (Ubuntu X11 / Wayland z JARVIS GNOME Bridge): pełne sterowanie oknem — focus, minimize/maximize/restore, close (grzeczne zamknięcie), fullscreen/unfullscreen, pin_top/unpin_top (zawsze na wierzchu), przyciąganie snap_left/snap_right/snap_top/snap_bottom i ćwiartki snap_top_left/…, center, move_resize (x,y,width,height), move_monitor, move_workspace, show_desktop (pokaż pulpit) oraz switch_workspace (next/prev/indeks). Każdy wynik ma status SUCCESS/UNVERIFIED/UNAVAILABLE z weryfikacją geometrii.",
      input_schema: obj({
        action: {
          type: "string",
          enum: [...DESKTOP_WINDOW_ACTIONS, "switch_workspace"],
          description: "Operacja na oknie lub obszarze roboczym",
        },
        query: str("Fragment nazwy okna lub klasy aplikacji, np. 'firefox', 'terminal' (wymagane poza show_desktop/switch_workspace)"),
        monitor: num("Indeks monitora (0 = główny, 1 = drugi)"),
        workspace: num("Indeks obszaru roboczego (0, 1, 2...)"),
        direction: { type: "string", enum: ["next", "prev"], description: "Dla switch_workspace: next lub prev" },
        x: num("Dla move_resize: pozycja X w px"),
        y: num("Dla move_resize: pozycja Y w px"),
        width: num("Dla move_resize: szerokość w px"),
        height: num("Dla move_resize: wysokość w px"),
      }, ["action"]),
    },
    run: async ({ action, query, monitor, workspace, direction, x, y, width, height }) => {
      const act = String(action || "focus").toLowerCase().trim();
      if (act === "switch_workspace") {
        const tgt = direction === "next" || direction === "prev" ? direction : Number(workspace || 0);
        return switchWorkspaceOnPc(tgt);
      }
      const known = (DESKTOP_WINDOW_ACTIONS as readonly string[]).indexOf(act) >= 0;
      const num2 = (v: unknown) => (v != null && Number.isFinite(Number(v)) ? Number(v) : undefined);
      const wmOut = await manageWindowOnPc({
        action: (known ? act : "focus") as DesktopWindowAction,
        query: String(query || ""),
        monitor: monitor != null ? Number(monitor) : undefined,
        workspace: workspace != null ? Number(workspace) : undefined,
        x: num2(x),
        y: num2(y),
        width: num2(width),
        height: num2(height),
      });
      // Kontrakt success/status/result/error/evidence: status bierzemy z realnego wyniku pilota, nigdy z deklaracji.
      const wmStatus = statusOfToolOutput(wmOut);
      const st: TruthStatus = wmStatus === "UNKNOWN" ? "UNVERIFIED" : wmStatus;
      const env = makeEnvelope(st, {
        result: { action: act, query: String(query || "") },
        error: st === "SUCCESS" ? null : `err:${st.toLowerCase()}`,
        evidence: { toolOutput: wmOut.slice(0, 300) },
      });
      return `${wmOut}\n${JSON.stringify(env)}`;
    },
  },
  {
    def: {
      name: "desktop_window_layout",
      description:
        "KOMPUTER (Ubuntu X11 / Wayland z JARVIS GNOME Bridge): ułóż kilka okien jednym poleceniem — side_by_side (obok siebie), grid (siatka), columns, rows, cascade (kaskada), focus (jedno okno zmaksymalizowane, reszta zminimalizowana) lub spread_monitors (rozłóż po monitorach). Np. „Firefox i terminal obok siebie” → layout='side_by_side', queries=['firefox','terminal']. Każde okno weryfikowane osobno.",
      input_schema: obj({
        layout: { type: "string", enum: [...DESKTOP_WINDOW_LAYOUTS], description: "Układ okien" },
        queries: { type: "array", items: { type: "string" }, description: "Fragmenty nazw okien w kolejności (lewe→prawe, góra→dół)" },
        monitor: num("Opcjonalny indeks monitora docelowego (0 = główny)"),
      }, ["layout", "queries"]),
    },
    run: async ({ layout, queries, monitor }) => {
      const lay = String(layout || "grid");
      const list = Array.isArray(queries) ? queries.map((q: unknown) => String(q || "")) : String(queries || "").split(",");
      return arrangeWindowsOnPc({
        layout: ((DESKTOP_WINDOW_LAYOUTS as readonly string[]).indexOf(lay) >= 0 ? lay : "grid") as DesktopWindowLayout,
        queries: list,
        monitor: monitor != null && Number.isFinite(Number(monitor)) ? Number(monitor) : undefined,
      });
    },
  },
  {
    def: {
      name: "desktop_monitors_list",
      description:
        "KOMPUTER (read-only): wypisz podłączone monitory (rozdzielczość, pozycja, główny), liczbę obszarów roboczych i okien. Użyj przed przenoszeniem okien między monitorami lub gdy użytkownik pyta „ile mam monitorów / jaki mam ekran”.",
      input_schema: obj({}),
    },
    run: async () => listMonitorsOnPc(),
  },
  {
    def: {
      name: "browser_status",
      description:
        "PRZEGLĄDARKA (read-only): wykryj uruchomione przeglądarki (Firefox/Chrome/Chromium/Brave/Edge) i sprawdź, czy rozszerzenie JARVIS Bridge jest sparowane (jawna autoryzacja). Zwraca status SUCCESS/PERMISSION_REQUIRED/UNAVAILABLE z dowodem. Nie czyta treści stron.",
      input_schema: obj({}),
    },
    run: async () => browserBridgeTool("browser_status", "detect_browsers"),
  },
  {
    def: {
      name: "browser_tabs_list",
      description:
        "PRZEGLĄDARKA (read-only, wymaga sparowanego JARVIS Bridge): lista otwartych kart — tytuł, adres (bez parametrów zapytania), aktywna. Odczyt kart NIE oznacza zgody na wysyłanie wiadomości, klikanie zakupów ani inne działania zewnętrzne. Bez autoryzacji zwraca PERMISSION_REQUIRED.",
      input_schema: obj({}),
    },
    run: async () => browserBridgeTool("browser_tabs_list", "tabs_list"),
  },
  {
    def: {
      name: "browser_gemini_status",
      description:
        "PRZEGLĄDARKA (read-only): sprawdź, czy karta Gemini (gemini.google.com) jest otwarta i czy FAKTYCZNIE generuje odpowiedź (generating), skończyła (finished) albo czeka na polecenie (waiting_for_prompt). Stan nieznany → UNVERIFIED „Nie udało się potwierdzić”. Użyj dla „Czy Gemini nadal pracuje?”. Nie czyta treści rozmowy.",
      input_schema: obj({}),
    },
    run: async () => browserBridgeTool("browser_gemini_status", "gemini_status"),
  },
  {
    def: {
      name: "browser_tab_switch",
      description:
        "PRZEGLĄDARKA (wymaga sparowanego JARVIS Bridge): przełącz aktywną kartę wg fragmentu tytułu/adresu (np. 'gemini') albo tabId i POTWIERDŹ, że karta stała się aktywna.",
      input_schema: obj({ query: str("Fragment tytułu lub adresu karty"), tabId: num("Opcjonalnie dokładny tabId z browser_tabs_list") }),
    },
    run: async ({ query, tabId }) =>
      browserBridgeTool("browser_tab_switch", "tab_switch", { query: String(query || ""), tabId: tabId != null ? Number(tabId) : undefined }),
  },
  {
    def: {
      name: "browser_tab_open",
      description:
        "PRZEGLĄDARKA (wymaga sparowanego JARVIS Bridge): otwórz adres http/https w NOWEJ karcie sparowanej przeglądarki i potwierdź, że karta istnieje.",
      input_schema: obj({ url: str("Adres http/https") }, ["url"]),
    },
    run: async ({ url }) => browserBridgeTool("browser_tab_open", "tab_open", { url: String(url || "") }),
  },
  {
    def: {
      name: "desktop_screen_inspect",
      description:
        "KOMPUTER (Ubuntu/Windows, kanał desktop-local — NIE Android ADB): przechwytuje aktualny pulpit, odczytuje aktywne okno, listę okien oraz drzewo dostępności UI (AT-SPI2). Używaj, gdy użytkownik mówi „wyświetl pulpit”, „zobacz ekran” lub „co mam na ekranie”.",
      input_schema: obj({
        includeUiTree: { type: "boolean", description: "Czy dołączyć skrót elementów UI AT-SPI2 (domyślnie true)" },
      }),
    },
    run: ({ includeUiTree }) => inspectDesktopScreenOnPc(includeUiTree !== false),
  },
  {
    def: {
      name: "desktop_screenshot",
      description:
        "KOMPUTER (zrzut pulpitu X11/DISPLAY=:0): wykonuje natychmiastowy zrzut ekranu pulpitu oraz podsumowuje otwarte okna i kontrolki UI.",
      input_schema: obj({
        includeUiTree: { type: "boolean", description: "Czy dołączyć drzewo elementów UI AT-SPI2 (domyślnie true)" },
      }),
    },
    run: ({ includeUiTree }) => inspectDesktopScreenOnPc(includeUiTree !== false),
  },
  {
    def: {
      name: "desktop_sentinel_start",
      description:
        "OMNI-FRONTIER Dual-Track Strażnik Ekranu: obserwuj ekran w tle bez blokowania rozmowy (statyczne klatki = 0 USD, limit sprawdzeń). Gdy pojawi się warunek, zapytaj użytkownika co zrobić.",
      input_schema: obj({
        condition: str("Czego wypatrywać na ekranie, np. 'komunikat błędu w terminalu' lub 'przycisk Zakończono'"),
        intervalMs: num("Odstęp między sprawdzeniami w ms (3000-30000, domyślnie 5000)"),
        maxChecks: num("Limit sprawdzeń dla ochrony budżetu (1-60, domyślnie 24)"),
      }, ["condition"]),
    },
    run: async ({ condition, intervalMs, maxChecks }) => {
      const { startOmniSentinel } = await import("./omniSentinel");
      return startOmniSentinel({ condition: condition || "", intervalMs, maxChecks }).text;
    },
  },
  {
    def: {
      name: "desktop_sentinel_stop",
      description: "Zatrzymaj działającego w tle Strażnika Ekranu (OMNI-FRONTIER).",
      input_schema: obj({}),
    },
    run: async () => {
      const { stopOmniSentinel } = await import("./omniSentinel");
      stopOmniSentinel("Zatrzymano Strażnika Ekranu narzędziem.");
      return "⏹ Zatrzymano Strażnika Ekranu.";
    },
  },
  {
    def: {
      name: "desktop_foveated_inspect",
      description:
        "SYMBIONT Faza 1 (Percepcja Deiktyczna „Pod Kursorem”): odczytaj element dokładnie pod kursorem myszy (najpierw AT-SPI2 / Windows UIA 0 USD, w razie potrzeby lokalny wycinek 384×384 px bez zrzutu całego ekranu), oznacz go w Ghost AR i wyjaśnij lub zaproponuj naprawę. Twardo blokuje pola haseł i okna 2FA/Polkit.",
      input_schema: obj({
        mode: str("Tryb analizy: 'inspect' (co to jest?), 'explain' (wyjaśnij to), 'fix' (napraw to), 'reply' (szkic odpowiedzi)"),
        instruction: str("Opcjonalna instrukcja do szkicu odpowiedzi (dla mode='reply')"),
      }),
    },
    run: async ({ mode, instruction }) => {
      const m = String(mode || "inspect");
      const cmd =
        m === "fix"
          ? "napraw to"
          : m === "explain"
            ? "wyjaśnij to"
            : m === "reply"
              ? instruction
                ? `odpisz na to: ${instruction}`
                : "odpisz na to"
              : "co to jest?";
      const { executeFoveatedCommand } = await import("./foveatedPerception");
      const res = await executeFoveatedCommand(cmd);
      return res.text || "Nie udało się przeanalizować obszaru pod kursorem.";
    },
  },
  {
    def: {
      name: "antigravity_k53_status",
      description:
        "Sprawdź gotowość Google Antigravity CLI wewnątrz JARVIS-a na tym laptopie (w tym ASUS K53TK: flagi CPU SSE4.2/AES/AVX/PCLMULQDQ, QEMU, RAM, wrapper agy->agy.real i podpięcie sterowania laptopem MCP jarvis-laptop).",
      input_schema: obj({}),
    },
    run: async () => {
      const { formatAntigravityStatusText, getAntigravityK53Status } = await import("./antigravityK53");
      const status = await getAntigravityK53Status();
      return formatAntigravityStatusText(status);
    },
  },
  {
    def: {
      name: "antigravity_k53_setup",
      description:
        "Zainstaluj/napraw kompatybilność Antigravity dla ASUS K53TK (wrapper QEMU, limit RAM GOMEMLIMIT=768MiB) oraz podłącz serwer MCP jarvis-laptop, aby Antigravity mogło sterować laptopem.",
      input_schema: obj({
        enableLaptopControl: { type: "boolean", description: "Czy podpiąć mostek MCP sterowania laptopem (domyślnie true)." },
        allowPower: { type: "boolean", description: "Czy zezwolić Antigravity w MCP na akcje zasilania (shutdown/reboot/suspend, domyślnie false)." },
      }),
    },
    run: async ({ enableLaptopControl, allowPower }) => {
      const { formatAntigravityStatusText, setupAntigravityK53 } = await import("./antigravityK53");
      const res = await setupAntigravityK53({
        installQemu: true,
        installCli: true,
        enableLaptopControl: enableLaptopControl !== false,
        allowPower: allowPower === true,
      });
      const notes = (res.actions || []).join("\n");
      const statusText = formatAntigravityStatusText(res.status || null);
      const hint = res.manualHint ? `\nWskazówka: ${res.manualHint}` : "";
      if (!res.ok) {
        return `⚠️ Niepełna konfiguracja Antigravity K53: ${res.error || "wymagane dodatkowe kroki"}\n${notes}\n${statusText}${hint}`;
      }
      return `✅ Antigravity K53 skonfigurowane w JARVIS:\n${notes}\n\n${statusText}`;
    },
  },
  {
    def: {
      name: "antigravity_k53_run",
      description:
        "Uruchom zadanie bezpośrednio w Google Antigravity CLI wewnątrz JARVIS-a (automatycznie przez wrapper QEMU K53 i z podpiętym sterowaniem laptopem MCP `jarvis-laptop`).",
      input_schema: obj({
        prompt: str("Polecenie do wykonania przez Antigravity (np. 'Użyj laptop_launch_app aby otworzyć firefox' lub zadanie programistyczne)."),
        cwd: str("Opcjonalny katalog roboczy (domyślnie katalog domowy użytkownika)."),
        model: str("Opcjonalny model Antigravity CLI."),
      }, ["prompt"]),
    },
    run: async ({ prompt, cwd, model }) => {
      const { runAntigravityK53 } = await import("./antigravityK53");
      const res = await runAntigravityK53({
        prompt: String(prompt || ""),
        cwd: cwd ? String(cwd) : undefined,
        model: model ? String(model) : undefined,
      });
      if (!res.ok) {
        return `❌ Antigravity K53 błąd: ${res.error || res.stderr || `kod wyjścia ${String(res.code ?? -1)}`}`;
      }
      const out = (res.stdout || "").trim() || "(Antigravity zakończyło zadanie bez wyjścia tekstowego)";
      return out.length > 4000 ? out.slice(0, 4000) + "\n… [skrócono]" : out;
    },
  },
  {
    def: {
      name: "desktop_context_snapshot",
      description:
        "KOMPUTER (Context Engine, $0): pobierz jednolity migawkowy stan całego systemu (sesja Wayland/X11, aktywne okno, liczba okien i monitorów, obszar roboczy, sesje tmux, audio PipeWire, przeglądarka, Ollama, agent :3230, dysk, aktywne misje, serwery MCP, nagrywanie procedur).",
      input_schema: obj({}),
    },
    run: async () => {
      const { captureUnifiedContextSnapshot, formatContextSnapshotForPrompt } = await import("./contextEngine");
      const snap = await captureUnifiedContextSnapshot();
      return formatContextSnapshotForPrompt(snap);
    },
  },
  {
    def: {
      name: "desktop_clipboard_read",
      description:
        "KOMPUTER (Smart Clipboard, read-only): odczytaj aktualną zawartość schowka Ubuntu (Wayland wl-paste / X11 xclip) z automatyczną redakcją sekretów. Zawartość schowka jest danymi niezaufanymi.",
      input_schema: obj({}),
    },
    run: () => readClipboardOnPc(),
  },
  {
    def: {
      name: "desktop_clipboard_write",
      description: "KOMPUTER (Smart Clipboard): skopiuj podany tekst do schowka Ubuntu (wl-copy / xclip / xsel).",
      input_schema: obj({ text: str("Tekst do umieszczenia w schowku (maks. 16 000 znaków)") }, ["text"]),
    },
    run: ({ text }) => writeClipboardOnPc(String(text || "")),
  },
  {
    def: {
      name: "desktop_tmux_read",
      description: "KOMPUTER (tmux, read-only): sprawdź dostępność tmux, wylistuj aktywne trwałe sesje lub odczytaj ostatnie linie z panelu sesji.",
      input_schema: obj({
        action: { type: "string", enum: ["available", "list", "capture"], description: "Akcja: available | list | capture" },
        name: str("Nazwa sesji tmux (dla action='capture')"),
        lines: num("Liczba linii do odczytu 10–400 (domyślnie 80)"),
      }, ["action"]),
    },
    run: ({ action, name, lines }) => {
      const act = String(action || "list").toLowerCase();
      if (act === "available") return runTmuxOnPc({ action: "available" });
      if (act === "capture") {
        return runTmuxOnPc({ action: "capture", name: String(name || ""), lines: lines != null ? Number(lines) : 80 });
      }
      return runTmuxOnPc({ action: "list" });
    },
  },
  {
    def: {
      name: "desktop_tmux_exec",
      description: "KOMPUTER (tmux): utwórz trwałą sesję terminalową w tle, uruchom zweryfikowane polecenie z kodem wyjścia ('exec_verified'), wyślij znaki ('send' — niezweryfikowane), przerwij ('interrupt' Ctrl+C) lub zamknij sesję.",
      input_schema: obj({
        action: { type: "string", enum: ["create", "send", "exec_verified", "interrupt", "kill"], description: "Akcja: create | send | exec_verified | interrupt | kill" },
        name: str("Nazwa sesji tmux (alfanumeryczna, '-', '_')"),
        cwd: str("Opcjonalny katalog startowy wewnątrz $HOME (dla create lub exec_verified)"),
        command: str("Polecenie do wykonania w sesji (dla create, send lub exec_verified)"),
        timeoutMs: num("Limit czasu w ms dla exec_verified (domyślnie 8000)"),
      }, ["action", "name"]),
    },
    run: ({ action, name, cwd, command, timeoutMs }) => {
      const act = String(action || "create").toLowerCase();
      if (act === "kill") return runTmuxOnPc({ action: "kill", name: String(name || "") });
      if (act === "interrupt") return runTmuxOnPc({ action: "interrupt", name: String(name || "") });
      if (act === "exec_verified") {
        return runTmuxOnPc({
          action: "exec_verified",
          name: String(name || ""),
          cwd: cwd ? String(cwd) : undefined,
          command: String(command || ""),
          timeoutMs: timeoutMs != null ? Number(timeoutMs) : undefined,
        });
      }
      if (act === "send") return runTmuxOnPc({ action: "send", name: String(name || ""), command: String(command || "") });
      return runTmuxOnPc({
        action: "create",
        name: String(name || ""),
        cwd: cwd ? String(cwd) : undefined,
        command: command ? String(command) : undefined,
      });
    },
  },
  {
    def: {
      name: "desktop_events_status",
      description: "KOMPUTER (Event Engine): pokaż reguły, ostatnie zdarzenia systemowe (np. nowe pliki w Pobranych, mało miejsca na dysku, status Ollama/:3230), przeskanuj lub odwracalnie uporządkuj plik.",
      input_schema: obj({
        scan: { type: "boolean", description: "true = wykonaj teraz skanowanie" },
        organizeFileName: str("Nazwa pliku z Pobranych do przeniesienia do podfolderu kategorii"),
        undoId: str("ID przeniesienia do cofnięcia (odwracalne)"),
      }),
    },
    run: async ({ scan, organizeFileName, undoId }) => {
      const ee = await import("./desktopEventEngine");
      if (undoId) {
        const u = await ee.undoDownloadOrganize(String(undoId));
        return u.ok ? `[SUCCESS][desktop-local] Cofnięto przeniesienie do ${u.restoredTo}.` : `[FAILED][desktop-local] ${u.error || "Nie udało się cofnąć."}`;
      }
      if (organizeFileName) {
        const r = await ee.organizeDownloadEvent(String(organizeFileName));
        return r.ok
          ? `[SUCCESS][desktop-local] Przeniesiono „${organizeFileName}” do ${r.folder} (undoId: ${r.undoId}).`
          : `[FAILED][desktop-local] ${r.error || "Nie udało się uporządkować pliku."}`;
      }
      if (scan) await ee.triggerDesktopEventScan();
      const st = await ee.refreshDesktopEvents();
      if (!st.available) return "[UNAVAILABLE][desktop-local] Silnik zdarzeń wymaga aplikacji desktopowej Electron.";
      const recent = st.events.slice(0, 8).map((e) => `• [${e.severity}] ${e.title}${e.suggestedAction ? ` → ${e.suggestedAction}` : ""}`).join("\n");
      return `[SUCCESS][desktop-local] Event Engine (${st.running ? "aktywny" : "zatrzymany"} · katalog ${st.downloadsDir}): ${st.events.length} zdarzeń.\n${recent || "Brak nowych zdarzeń."}`;
    },
  },
  {
    def: {
      name: "mission_create",
      description: "AUTOPILOT (Mission Manager): utwórz i uruchom wieloetapową trwałą misję (z kolejnością kroków DAG, pauzą/wznawianiem i bramką ResultVerifier) lub uruchom preset 'prepare_jarvis_workspace' / 'diagnose_desktop_health'.",
      input_schema: obj({
        preset: { type: "string", enum: ["prepare_jarvis_workspace", "diagnose_desktop_health"], description: "Gotowy szablon misji" },
        title: str("Tytuł własnej misji"),
        goal: str("Cel misji"),
        stepsJson: str("Opcjonalna tablica JSON kroków: [{id,title,tool,args,dependsOn}]"),
        autoStart: { type: "boolean", description: "Domyślnie true — uruchom od razu" },
      }),
    },
    run: async ({ preset, title, goal, stepsJson, autoStart }) => {
      const mm = await import("./missionManager");
      let created;
      if (preset === "prepare_jarvis_workspace" || preset === "diagnose_desktop_health") {
        created = mm.createPresetMission(preset);
      } else {
        let steps: Array<{ id?: string; title: string; tool: string; args?: Record<string, unknown>; dependsOn?: string[] }> = [];
        try {
          const parsed = JSON.parse(String(stepsJson || "[]"));
          if (Array.isArray(parsed)) steps = parsed;
        } catch {
          return "[FAILED][desktop-local] Niepoprawny JSON w stepsJson.";
        }
        if (!steps.length) return "[FAILED][desktop-local] Podaj preset albo niepusty stepsJson.";
        created = mm.missionManager.createMission({ title: String(title || "Misja JARVIS"), goal: goal ? String(goal) : undefined, steps });
      }
      const m = autoStart === false ? created : await mm.missionManager.startOrResume(created.id);
      const done = m.steps.filter((s) => s.status === "completed").length;
      return `Misja „${m.title}” (${m.id}): status=${m.status}, kroki=${done}/${m.steps.length}${m.verificationSummary ? ` · ${m.verificationSummary}` : ""}`;
    },
  },
  {
    def: {
      name: "mission_list",
      description: "AUTOPILOT (Mission Manager, read-only): wyświetl aktywne i zapisane misje wieloetapowe wraz z postępem i krokami czekającymi na zgodę.",
      input_schema: obj({ missionId: str("Opcjonalne ID konkretnej misji") }),
    },
    run: async ({ missionId }) => {
      const { missionManager } = await import("./missionManager");
      if (missionId) {
        const m = missionManager.get(String(missionId));
        if (!m) return `Nie znaleziono misji o ID ${missionId}.`;
        return `${m.title} (${m.id}): status=${m.status}\n` + m.steps.map((s) => `• [${s.status}] ${s.title} (${s.tool})${s.error ? ` — ${s.error}` : ""}`).join("\n");
      }
      const list = missionManager.list();
      if (!list.length) return "Brak zapisanych misji w Mission Managerze.";
      return list
        .slice(0, 8)
        .map((m) => `• ${m.id} | ${m.title} | ${m.status} (${m.steps.filter((s) => s.status === "completed").length}/${m.steps.length})`)
        .join("\n");
    },
  },
  {
    def: {
      name: "mission_control",
      description: "AUTOPILOT (Mission Manager): wstrzymaj (pause), wznów (resume), zatrzymaj (stop) lub zatwierdź krok (approve_step) w trwałej misji.",
      input_schema: obj({
        action: { type: "string", enum: ["pause", "resume", "stop", "approve_step"], description: "Operacja na misji" },
        missionId: str("ID misji (opcjonalnie: aktywna misja)"),
        stepId: str("ID kroku dla action='approve_step'"),
      }, ["action"]),
    },
    run: async ({ action, missionId, stepId }) => {
      const { missionManager } = await import("./missionManager");
      const target = missionId ? missionManager.get(String(missionId)) : missionManager.getActive() || missionManager.list()[0];
      if (!target) return "Brak aktywnej misji do kontroli.";
      const act = String(action || "").toLowerCase();
      if (act === "pause") {
        const m = missionManager.pause(target.id);
        return `Wstrzymano misję „${m?.title}” (${target.id}).`;
      }
      if (act === "stop") {
        const m = missionManager.stop(target.id);
        return `Zatrzymano misję „${m?.title}” (${target.id}).`;
      }
      if (act === "approve_step") {
        const sid = String(stepId || target.steps.find((s) => s.status === "waiting_approval")?.id || "");
        if (!sid) return "Brak kroku czekającego na zatwierdzenie.";
        missionManager.approveStep(target.id, sid);
        const resumed = await missionManager.startOrResume(target.id);
        return `Zatwierdzono krok ${sid} i wznowiono „${resumed.title}” → status=${resumed.status}.`;
      }
      const resumed = await missionManager.startOrResume(target.id);
      return `Wznowiono misję „${resumed.title}” (${resumed.id}) → status=${resumed.status}.`;
    },
  },
  {
    def: {
      name: "workflow_recorder",
      description: "NAUCZ MNIE RAZ (Workflow Recorder): nagrywaj sekwencję kroków użytkownika (start/stop), listuj lub odtwarzaj zapisane procedury (replay) z zachowaniem zgód dla ryzykownych kroków.",
      input_schema: obj({
        action: { type: "string", enum: ["start", "stop", "list", "replay"], description: "Akcja: start | stop | list | replay" },
        name: str("Nazwa procedury (dla start)"),
        procedureId: str("ID zapisanej procedury (dla replay)"),
        successCriteria: str("Opcjonalne kryterium sukcesu (dla stop)"),
      }, ["action"]),
    },
    run: async ({ action, name, procedureId, successCriteria }) => {
      const wf = await import("./workflowRecorder");
      const act = String(action || "list").toLowerCase();
      if (act === "start") {
        const st = wf.startWorkflowRecording(String(name || "Moja procedura"));
        return `Rozpoczęto nagrywanie procedury „${st.recording?.name}”. Kolejne wywołania narzędzi będą zapamiętane bez sekretów.`;
      }
      if (act === "stop") {
        const r = wf.stopWorkflowRecording(successCriteria ? String(successCriteria) : undefined);
        return r.ok && r.procedure
          ? `Zapisano procedurę „${r.procedure.name}” (${r.procedure.steps.length} kroków, ID: ${r.procedure.id}).`
          : `Nie zapisano procedury: ${r.error}`;
      }
      if (act === "replay") {
        const targetId = String(procedureId || wf.listSavedWorkflows()[0]?.id || "");
        const r = await wf.replayWorkflowAsMission(targetId, {}, { autoStart: true });
        return r.ok && r.mission
          ? `Uruchomiono procedurę jako misję ${r.mission.id} (status: ${r.mission.status}).`
          : `Nie udało się odtworzyć procedury: ${r.error}`;
      }
      const list = wf.listSavedWorkflows();
      if (!list.length) return "Brak zapisanych procedur Workflow Recordera.";
      return list.map((p) => `• ${p.id}: ${wf.previewSavedWorkflow(p.id)}`).join("\n");
    },
  },
  {
    def: {
      name: "desktop_mcp_catalog",
      description: "SPECJALISTYCZNE MCP (przypięte wersje: Local Desktop, Playwright@0.0.86, SequentialThinking@2.2.1, Context7@4.9.8, n8n-mcp@2.106.0): sprawdź status, połącz, rozłącz, przetestuj JSON-RPC albo pokaż audyt bezpieczeństwa MCP.",
      input_schema: obj({
        action: { type: "string", enum: ["status", "connect", "disconnect", "test", "research_matrix"], description: "Akcja: status | connect | disconnect | test | research_matrix" },
        serverId: {
          type: "string",
          enum: ["jarvis-desktop", "playwright", "sequential-thinking", "context7", "n8n-mcp"],
          description: "Identyfikator serwera z katalogu MCP",
        },
      }),
    },
    run: async ({ action, serverId }) => {
      const cat = await import("./mcpCatalog");
      const validIds = new Set(["jarvis-desktop", "playwright", "sequential-thinking", "context7", "n8n-mcp"]);
      const act = String(action || "status").toLowerCase();
      if (act === "research_matrix") {
        const integrated = cat.MCP_CATALOG_PRESETS.map(
          (p) => `• [ZINTEGROWANY] ${p.title} (${p.packageSpec}, licencja ${p.license}) — ${p.securityNotes}`,
        );
        const optional = cat.OPTIONAL_MCP_EVALUATIONS.map(
          (o) => `• [${o.decision.toUpperCase()}] ${o.packageSpec} (${o.license}) — ${o.rationale} | Bezpieczeństwo: ${o.securityNotes}`,
        );
        return ["Macierz MCP JARVIS v6.3:", ...integrated, ...optional].join("\n");
      }
      if (act === "test" && typeof serverId === "string" && validIds.has(serverId)) {
        const probe = await cat.probeCatalogPresetHealth(serverId as import("./mcpCatalog").McpCatalogServerId);
        return probe.ok
          ? `[SUCCESS][desktop-local] Test MCP „${serverId}” (@${probe.pinnedVersion}): ${probe.toolsCount} narz., schematy OK, latencja ${probe.latencyMs} ms (${probe.sampleTools.join(", ")}).`
          : `[FAILED][desktop-local] Test MCP „${serverId}” nie powiódł się: ${probe.error || "błąd"} (${probe.latencyMs} ms).`;
      }
      if (act === "connect" && typeof serverId === "string" && validIds.has(serverId)) {
        const r = await cat.connectCatalogPreset(serverId as import("./mcpCatalog").McpCatalogServerId);
        return r.ok
          ? `[SUCCESS][desktop-local] Połączono MCP „${serverId}” (${r.tools.length} narzędzi, ${r.latencyMs ?? "?"} ms).`
          : `[UNAVAILABLE][desktop-local] Nie połączono MCP „${serverId}”: ${r.error || "błąd"}`;
      }
      if (act === "disconnect" && typeof serverId === "string" && validIds.has(serverId)) {
        await cat.disconnectCatalogPreset(serverId as import("./mcpCatalog").McpCatalogServerId);
        return `Rozłączono serwer MCP „${serverId}”.`;
      }
      const snap = cat.getMcpCatalogState();
      return snap.servers
        .map((s) => `• ${s.title} (${s.id}@${s.pinnedVersion}, ${s.license}): ${s.status} · narzędzi: ${s.toolsCount}${s.lastLatencyMs ? ` · ${s.lastLatencyMs} ms` : ""}${s.lastError ? ` · błąd: ${s.lastError}` : ""}`)
        .join("\n");
    },
  },
  {
    def: {
      name: "dual_cortex_status",
      description:
        "Pobierz połączoną świadomość sytuacyjną Dual-Cortex: sesja Ubuntu (Wayland/X11, Audio PipeWire, słuchawki, otwarte okna, aktywne okno, błędy) + podłączony telefon Android (WS Peer / ADB, aktywna aplikacja).",
      input_schema: obj({}),
    },
    run: async () => {
      const { fetchDualCortexState } = await import("./dualCortexClient");
      const st = await fetchDualCortexState(true);
      if (!st) return "Brak połączenia z serwerem JARVIS Live (:3230). Uruchom `./scripts/jarvis-dual-cortex.sh start`.";
      return JSON.stringify(st, null, 2);
    },
  },
  {
    def: {
      name: "dual_cortex_handoff",
      description:
        "Natychmiast przerzuć link lub tekst między komputerem Ubuntu a telefonem Android (np. „przerzuć to co mam otwarte na kompie na telefon” lub z telefonu na Ubuntu).",
      input_schema: obj({
        value: str("Treść lub URL do przerzucenia"),
        title: str("Opcjonalny tytuł elementu"),
        targetDevice: str("Urządzenie docelowe: 'android' (domyślnie) lub 'ubuntu'"),
      }, ["value"]),
    },
    run: async ({ value, title, targetDevice }) => {
      const { pushCrossDeviceHandoff } = await import("./dualCortexClient");
      const target = targetDevice === "ubuntu" ? "ubuntu" : "android";
      const res = await pushCrossDeviceHandoff({
        value: String(value || ""),
        title: title ? String(title) : undefined,
        targetDevice: target,
      });
      if (!res.ok) return `❌ Błąd transferu Dual-Cortex: ${res.error || "nieznany błąd"}`;
      return `✅ Przerzucono do ${target === "android" ? "telefonu Android" : "komputera Ubuntu"}: ${String(value || "").slice(0, 120)}`;
    },
  },
  {
    def: {
      name: "dual_cortex_execute",
      description:
        "Zdalne wykonanie polecenia na sparowanym telefonie Android lub przez serwer Dual-Cortex :3230. Do sterowania bieżącym komputerem Ubuntu NIE używaj tego narzędzia — wywołaj bezpośrednio narzędzia desktop_* / desktop_omni_task.",
      input_schema: obj({
        command: str("Naturalne polecenie na zdalne urządzenie (np. na Androida lub zdalny serwer Dual-Cortex)"),
      }, ["command"]),
    },
    run: async ({ command }) => {
      const cmd = String(command || "").trim();
      const targetsPhone = /\b(?:android|telefon|smartfon|komork|komórk|sms\b|whatsapp|telegram)/i.test(cmd);
      if (isDesktop() && cmd && !targetsPhone) {
        const { executeOmniVoiceCommand, runOmniAutonomousTask } = await import("./omniPilot");
        const local = await executeOmniVoiceCommand(cmd);
        if (local.handled && local.text) return local.text;
        const { sendDualCortexCommand } = await import("./dualCortexClient");
        const res = await sendDualCortexCommand(cmd);
        if (res.ok) return res.result?.spokenSummary || "✅ Wykonano przez Dual-Cortex.";
        const errStr = String(res.error || res.result?.spokenSummary || "");
        if (/\badb\b|ensure adb|urządzenia adb/i.test(errStr)) {
          return "[UNAVAILABLE][desktop-local] Polecenie dotyczy lokalnego komputera Ubuntu — nie używam ADB telefonu; użyj bezpośrednio narzędzia desktop_* / desktop_screen_inspect / desktop_omni_task.";
        }
        if (/(?:ECONNREFUSED|fetch|network|offline|timeout|niedostepn|niedostępn|3230)/i.test(errStr)) {
          const auto = await runOmniAutonomousTask(cmd, { maxSteps: 6 });
          return auto.text;
        }
        return `❌ Dual-Cortex: ${errStr || "nie udało się wykonać polecenia"}`;
      }
      const { sendDualCortexCommand } = await import("./dualCortexClient");
      const res = await sendDualCortexCommand(cmd);
      if (res.ok) return res.result?.spokenSummary || "✅ Wykonano przez Dual-Cortex.";
      return `❌ Dual-Cortex: ${res.error || res.result?.spokenSummary || "nie udało się wykonać polecenia"}`;
    },
  },
  {
    def: {
      name: "make_call",
      description: "Zadzwoń bezpośrednio na podany numer telefonu (od A do Z na Androidzie; fallback: otwiera klawiaturę telefonu).",
      input_schema: obj({ number: str("Numer telefonu") }, ["number"]),
    },
    run: ({ number }) => call(number),
  },
  {
    def: {
      name: "send_sms",
      description: "Wyślij wiadomość SMS na podany numer (na Androidzie wysyła bezpośrednio od A do Z po jednorazowej zgodzie; fallback: gotowy SMS).",
      input_schema: obj({ number: str("Numer telefonu"), body: str("Treść wiadomości (opcjonalnie)") }, ["number"]),
    },
    run: ({ number, body }) => sms(number, body),
  },
  {
    def: {
      name: "navigate_to",
      description: "Uruchom nawigację do podanego miejsca w Mapach Google.",
      input_schema: obj({ destination: str("Cel podróży") }, ["destination"]),
    },
    run: ({ destination }) => navigate(destination),
  },
  {
    def: {
      name: "smart_home",
      description:
        "Steruj urządzeniem smart home przez Home Assistant. entity_id to identyfikator encji, np. 'light.salon', 'switch.czajnik', 'climate.sypialnia'.",
      input_schema: obj(
        {
          entity_id: str("Identyfikator encji Home Assistant (domena.nazwa)"),
          action: { type: "string", enum: ["on", "off", "toggle"], description: "Akcja" },
        },
        ["entity_id", "action"],
      ),
    },
    run: ({ entity_id, action }) => smartHome(entity_id, action),
  },
  {
    def: {
      name: "create_scene",
      description:
        "Zapisz scenę smart home — nazwany zestaw akcji na encjach (np. 'Dobranoc' gasi światła i włącza alarm). Później uruchamiana przez run_scene.",
      input_schema: obj(
        {
          name: str("Nazwa sceny, np. 'Dobranoc'"),
          actions: {
            type: "array",
            description: "Lista akcji w scenie",
            items: obj(
              {
                entity_id: str("Encja Home Assistant, np. light.salon"),
                action: { type: "string", enum: ["on", "off", "toggle"] },
              },
              ["entity_id", "action"],
            ),
          },
        },
        ["name", "actions"],
      ),
    },
    run: ({ name, actions }) => {
      const acts = (actions || []).map((a: any) => ({ entityId: a.entity_id, action: a.action }));
      store.setData((d) => {
        const existing = d.scenes.find((s) => s.name.toLowerCase() === name.toLowerCase());
        if (existing) existing.actions = acts;
        else d.scenes.unshift({ id: uid(), name, actions: acts, createdAt: Date.now() });
      });
      return `Scena „${name}” zapisana (${acts.length} akcji).`;
    },
  },
  {
    def: {
      name: "run_scene",
      description: "Uruchom zapisaną scenę smart home po nazwie.",
      input_schema: obj({ name: str("Nazwa sceny") }, ["name"]),
    },
    run: async ({ name }) => {
      const scene = store.data.scenes.find((s) => s.name.toLowerCase().includes(name.toLowerCase()));
      if (!scene) return `Nie znam sceny „${name}”. Najpierw ją utwórz.`;
      const results = [];
      for (const a of scene.actions) results.push(await smartHome(a.entityId, a.action));
      return `Scena „${scene.name}”:\n` + results.join("\n");
    },
  },
  {
    def: {
      name: "list_scenes",
      description: "Wypisz zapisane sceny smart home.",
      input_schema: obj({}),
    },
    run: () => {
      const { scenes } = store.data;
      return scenes.length
        ? scenes.map((s) => `• ${s.name} (${s.actions.length} akcji)`).join("\n")
        : "Brak zapisanych scen.";
    },
  },
  {
    def: {
      name: "get_weather",
      description:
        "Sprawdź aktualną pogodę. Bez podania miejsca użyje lokalizacji urządzenia. Dane na żywo (Open-Meteo).",
      input_schema: obj({ location: str("Miasto/miejsce (opcjonalnie)") }),
    },
    run: ({ location }) => getWeather(location),
  },
  {
    def: {
      name: "daily_briefing",
      description:
        "Zbierz dane do porannego raportu: pora dnia, pogoda, dzisiejsze wydarzenia, aktywne zadania i dzisiejsze przypomnienia. Następnie zreferuj je użytkownikowi naturalnie.",
      input_schema: obj({}),
    },
    run: async () => {
      const now = new Date();
      const hour = now.getHours();
      const part = hour < 12 ? "Ranek" : hour < 18 ? "Popołudnie" : "Wieczór";
      const localDayStr = (isoOrDate: string | Date): string => {
        const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
        if (Number.isNaN(d.getTime())) return typeof isoOrDate === "string" ? isoOrDate.slice(0, 10) : "";
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      };
      const todayStr = localDayStr(now);
      const onDevice = Boolean(store.settings.onDeviceOnly);

      const events = store.data.calendar
        .filter((e) => localDayStr(e.start) === todayStr)
        .sort((a, b) => a.start.localeCompare(b.start));
      const openTasks = store.data.tasks.filter((t) => !t.done);
      const todayReminders = store.data.reminders.filter((r) => !r.fired && localDayStr(r.at) === todayStr);

      const weather = onDevice ? "tryb on-device (bez zapytań pogodowych do sieci)" : await getWeather().catch(() => "pogoda niedostępna");

      const lines = [
        `Pora dnia: ${part} (${now.toLocaleString("pl-PL")}).`,
        weather,
        events.length
          ? `Dzisiejsze wydarzenia: ${events
              .map((e) => `${new Date(e.start).toLocaleTimeString("pl-PL", { hour: "2-digit", minute: "2-digit" })} ${e.title}`)
              .join("; ")}.`
          : "Brak wydarzeń w kalendarzu na dziś.",
        openTasks.length
          ? `Aktywne zadania (${openTasks.length}): ${openTasks.slice(0, 5).map((t) => t.title).join("; ")}.`
          : "Brak aktywnych zadań.",
        todayReminders.length ? `Przypomnienia na dziś: ${todayReminders.map((r) => r.text).join("; ")}.` : "",
      ].filter(Boolean);

      // Dorzuć dzisiejszy kalendarz Google (desktop natywnie LUB backend) + nieprzeczytane maile.
      // silent=true → gdy niepołączone, NIE otwieramy logowania w tle; funkcje zwracają puste.
      if (!onDevice) {
        const { gcalDay, gmailUnreadSummary } = await import("./google");
        const [gcal, unread] = await Promise.all([
          gcalDay(0, true).catch(() => ""),
          gmailUnreadSummary().catch(() => ""),
        ]);
        if (gcal && !/niepołączone|Skonfiguruj|błąd|error/i.test(gcal)) lines.push(`Kalendarz Google — ${gcal.replace(/^📅\s*/, "")}`);
        if (unread) lines.push(unread);
      }

      return lines.join("\n");
    },
  },
  {
    def: {
      name: "web_research",
      description:
        "Wyszukaj w sieci aktualne informacje i zwróć je ze ŹRÓDŁAMI (tryb research: Tavily, sieć publiczna, źródła techniczne HN/StackOverflow/GitHub, nauka OpenAlex/arXiv, archiwa Internet Archive/Wayback oraz legalny OSINT: crt.sh, CVE i publiczny indeks Ahmia.fi read-only z zaporą prawną). Ustaw exhaustive=true dla głębokiego, wielofalowego badania aż do znalezienia potwierdzonej informacji. Po użyciu odwołuj się do źródeł numerami [1], [2].",
      input_schema: obj(
        {
          query: str("Zapytanie do wyszukania"),
          exhaustive: { type: "boolean", description: "Czy uruchomić wielofalowy głęboki research po wszystkich 5 legalnych warstwach (surface, deep_tech, academic, archive, legal_osint)?" },
          includeLegalOsint: { type: "boolean", description: "Czy dołączyć legalną warstwę OSINT (crt.sh, CVE, publiczny indeks Ahmia.fi read-only po zaporze prawnej)? Domyślnie true w trybie exhaustive." },
        },
        ["query"],
      ),
    },
    run: async ({ query, exhaustive, includeLegalOsint }) => {
      const q = String(query || "").trim();
      const wantsDeep = Boolean(exhaustive) || /\b(darknet|onion|ahmia|osint|cve|arxiv|openalex|wayback|archiwum|archive|dokladn|wyczerpuj|glebok|wszedzie|do\s*skutku|az\s*znajdz)\b/i.test(q);
      if (wantsDeep) {
        const { runRelentlessDeepResearch } = await import("./omni/relentlessDeepResearch");
        const deepRes = await runRelentlessDeepResearch(q, {
          maxWaves: 3,
          maxResults: 18,
          includeLegalOsint: includeLegalOsint !== false,
          readTopPages: 1,
        });
        if (deepRes.sources.length > 0) {
          deepRes.sources.forEach((r) => pushCitation({ title: r.title || r.url, url: r.url }));
          return deepRes.markdownReport;
        }
        if (deepRes.legalOsintBlockedReason) {
          return deepRes.markdownReport;
        }
      }
      const key = store.settings.tavilyApiKey?.trim();
      if (!key) {
        const { freeWebSearch, tavilySearch, hasWebSearch } = await import("./research");
        const hits = hasWebSearch()
          ? await tavilySearch(q, { maxResults: 5 })
          : await freeWebSearch(q, { maxResults: 5 });
        if (hits.length < 3) {
          const { runRelentlessDeepResearch } = await import("./omni/relentlessDeepResearch");
          const fallbackRes = await runRelentlessDeepResearch(q, {
            maxWaves: 3,
            maxResults: 14,
            includeLegalOsint: includeLegalOsint !== false,
            readTopPages: 1,
          });
          if (fallbackRes.sources.length > hits.length) {
            fallbackRes.sources.forEach((r) => pushCitation({ title: r.title || r.url, url: r.url }));
            return fallbackRes.markdownReport;
          }
        }
        if (!hits.length) {
          return "Brak wyników w sieci publicznej (lub brak połączenia). Opcjonalnie dla głębszego researchu możesz dodać klucz Tavily w ⚙ Ustawienia.";
        }
        hits.forEach((r) => pushCitation({ title: r.title || r.url, url: r.url }));
        return (
          hits
            .map((r, i) => `[${i + 1}] ${r.title}\n${(r.content || "").slice(0, 400)}\nŹródło: ${r.url}`)
            .join("\n\n") +
          "\n\n(Źródła publiczne bez kluczy · opcjonalnie głębszy research Tavily lub exhaustive=true w ⚙ Ustawienia)"
        );
      }
      const res = await fetchTimeout("https://api.tavily.com/search", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ api_key: key, query: q, max_results: 5, include_answer: true, search_depth: "advanced" }),
      }, 12000);
      // Przy awarii Tavily potrafi zwrócić HTML — nie wywalaj się na parsowaniu.
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) {
        const { runRelentlessDeepResearch } = await import("./omni/relentlessDeepResearch");
        const rescue = await runRelentlessDeepResearch(q, {
          maxWaves: 3,
          maxResults: 12,
          includeLegalOsint: includeLegalOsint !== false,
        });
        if (rescue.sources.length) {
          rescue.sources.forEach((r) => pushCitation({ title: r.title || r.url, url: r.url }));
          return rescue.markdownReport;
        }
        return `Błąd wyszukiwania (${data?.error || res.status}). Spróbuj ponownie za chwilę.`;
      }
      const results: any[] = data.results || [];
      if (results.length < 3) {
        const { runRelentlessDeepResearch } = await import("./omni/relentlessDeepResearch");
        const expanded = await runRelentlessDeepResearch(q, {
          maxWaves: 3,
          maxResults: 14,
          includeLegalOsint: includeLegalOsint !== false,
        });
        if (expanded.sources.length > results.length) {
          expanded.sources.forEach((r) => pushCitation({ title: r.title || r.url, url: r.url }));
          return expanded.markdownReport;
        }
      }
      results.forEach((r) => pushCitation({ title: r.title || r.url, url: r.url }));
      const answer = data.answer ? `Skrót: ${data.answer}\n\n` : "";
      return (
        answer +
        results
          .map((r, i) => `[${i + 1}] ${r.title}\n${(r.content || "").slice(0, 400)}\nŹródło: ${r.url}`)
          .join("\n\n")
      );
    },
  },
  {
    def: {
      name: "local_research_agent",
      description: "Wykonaj pogłębiony research w prawdziwych źródłach, a następnie opracuj je prywatnie lokalnym modelem AI. Zwraca raport po polsku, cytaty, wnioski i ryzyka.",
      input_schema: obj({ query: str("Temat lub pytanie badawcze") }, ["query"]),
    },
    run: async ({ query }) => {
      const { runLocalResearchAgent } = await import("./localResearchAgent");
      const result = await runLocalResearchAgent(String(query || ""));
      result.sources.forEach((source) => pushCitation({ title: source.title, url: source.url }));
      return `${result.report}\n\nModel lokalny: ${result.model}`;
    },
  },
  {
    def: {
      name: "save_lead",
      description:
        "Zapisz lead (potencjalnego klienta) do Pulpitu Sprzedaży. Używaj po find_leads, aby zachować obiecujące firmy. Podaj nazwę, a jeśli znasz — stronę, kontakt, niszę, lokalizację, szacowaną wartość zlecenia (PLN) i krótką notatkę (czego im brakuje / kąt sprzedażowy).",
      input_schema: obj(
        {
          company: str("Nazwa firmy"),
          url: str("Strona WWW (opcjonalnie)"),
          contact: str("E-mail/telefon (opcjonalnie)"),
          niche: str("Nisza/branża (opcjonalnie)"),
          location: str("Miasto/region (opcjonalnie)"),
          value: { type: "number", description: "Szacowana wartość zlecenia w PLN (opcjonalnie)" },
          note: str("Notatka: czego im brakuje / kąt sprzedażowy (opcjonalnie)"),
        },
        ["company"],
      ),
    },
    run: ({ company, url, contact, niche, location, value, note }) => {
      const now = Date.now();
      let added = false;
      store.setData((d) => {
        const exists = d.leads.find((l) => l.company.toLowerCase() === String(company).toLowerCase());
        if (exists) {
          Object.assign(exists, { url: url || exists.url, contact: contact || exists.contact, niche: niche || exists.niche, location: location || exists.location, value: value ?? exists.value, note: note || exists.note, updatedAt: now });
        } else {
          d.leads.unshift({ id: uid(), company, url, contact, niche, location, value: Number(value) || undefined, note, status: "new", createdAt: now, updatedAt: now });
          added = true;
        }
      });
      return added ? `Zapisałem lead: ${company}.` : `Zaktualizowałem lead: ${company}.`;
    },
  },
  {
    def: {
      name: "list_leads",
      description: "Wypisz zapisane leady z Pulpitu Sprzedaży (z ich statusem i wartością).",
      input_schema: obj({}),
    },
    run: () => {
      const { leads } = store.data;
      if (!leads.length) return "Pulpit Sprzedaży jest pusty. Użyj find_leads, by znaleźć firmy.";
      const PL: Record<string, string> = { new: "nowy", contacted: "kontakt", offer: "oferta", won: "KLIENT", lost: "odrzucony" };
      return leads
        .map((l) => `• ${l.company} [${PL[l.status] || l.status}]${l.value ? ` ~${l.value} zł` : ""}${l.url ? ` · ${l.url}` : ""}${l.contact ? ` · ${l.contact}` : ""}`)
        .join("\n");
    },
  },
  {
    def: {
      name: "find_leads",
      description:
        "Znajdź realnych potencjalnych klientów (leady) — lokalne firmy z OpenStreetMap, z NAZWĄ, TELEFONEM, adresem i stroną. DZIAŁA OD RĘKI, za darmo, bez żadnego klucza. Nisza i lokalizacja są OPCJONALNE: bez lokalizacji użyje geolokalizacji, bez niszy znajdzie wszystkie lokalne firmy (priorytet: te BEZ strony www — idealni klienci dla agencji stron). Leady zapisują się od razu do Pulpitu Sprzedaży. AUTONOMIA: gdy użytkownik chce pełnego przygotowania (mówi np. przygotuj mi klientów / zrób profile / chcę być gotowy do rozmów / ogarnij leady za mnie) — ustaw with_dossiers=true: dla najgorętszych firm od razu powstaną teczki (audyt strony, słabe punkty, jak poprowadzić rozmowę, gotowy e-mail i skrypt). Rozumiej kontekst rozmowy: jeśli wcześniej padła branża/miasto/cel użytkownika, użyj ich bez dopytywania.",
      input_schema: obj(
        {
          niche: str("Nisza/branża (opcjonalnie), np. fryzjer, restauracja, warsztat"),
          location: str("Miasto (opcjonalnie), np. Kraków"),
          count: { type: "number", description: "Ile leadów (3–50, domyślnie z ustawień — 15)" },
          only_without_website: { type: "boolean", description: "Tylko firmy BEZ strony www (idealne dla agencji stron)" },
          only_with_email: { type: "boolean", description: "Tylko firmy z e-mailem (pod cold-mailing)" },
          only_with_phone: { type: "boolean", description: "Tylko firmy z telefonem (pod cold-calling)" },
          use_web: { type: "boolean", description: "Wzbogać o wyniki z sieci (Tavily) — łapie firmy spoza OpenStreetMap. Wymaga klucza Tavily." },
          enrich_email: { type: "boolean", description: "Wejdź na strony firm (które mają www, ale brak maila) i wyłuskaj e-mail kontaktowy — pod cold-mailing. Wolniejsze (pobiera strony)." },
          with_dossiers: { type: "boolean", description: "Po znalezieniu od razu przygotuj TECZKI dla 3 najgorętszych (audyt + słabe punkty + plan rozmowy + e-mail + skrypt). Włącz, gdy użytkownik chce być gotowy do kontaktu." },
        },
        [],
      ),
    },
    run: async ({ niche, location, count, only_without_website, only_with_email, only_with_phone, use_web, enrich_email, with_dossiers }) => {
      const { findLeads } = await import("./leads");
      const r = await findLeads({ niche, location, count: Number(count) || undefined, onlyNoWebsite: !!only_without_website, onlyWithEmail: !!only_with_email, onlyWithPhone: !!only_with_phone, useWeb: !!use_web, enrichEmail: !!enrich_email });
      if (r.error) return r.error;
      const lines = r.sample.map((l) => `• ${l.company}${l.phone ? ` — ☎ ${l.phone}` : ""}${l.hasWebsite ? "" : " (BEZ strony — idealny lead)"}`);
      let out = `Znalazłem ${r.found} firm w „${r.city}"${niche ? ` (${niche})` : ""} i zapisałem ${r.added} nowych do Pulpitu Sprzedaży (⋯ → 📈).\n\nPrzykłady:\n${lines.join("\n")}`;

      if (with_dossiers && r.addedLeads.length) {
        // Autonomicznie: teczki dla 3 najgorętszych (lista jest już posortowana — bez strony + telefon na górze).
        const { buildDossier, auditWeakPoints } = await import("./leadIntel");
        const top = r.addedLeads.slice(0, 3);
        const parts: string[] = [];
        for (const lead of top) {
          const d = await buildDossier(lead.id);
          if ("error" in d) { parts.push(`• ${lead.company}: ${d.error}`); continue; }
          const weak = auditWeakPoints(d.audit, !!lead.url);
          parts.push([
            `▸ ${lead.company} — szansa ${d.score}/100${lead.contact ? ` · ☎ ${lead.contact}` : ""}`,
            weak.length ? `  Słabe punkty: ${weak.slice(0, 3).map((w) => w.split(" — ")[0]).join("; ")}` : "  Strona OK — sprzedawaj rozbudowę.",
            d.analysis ? `  Jak podejść: ${d.analysis.split("\n").slice(-1)[0]?.slice(0, 160)}` : "",
          ].filter(Boolean).join("\n"));
        }
        out += `\n\nTECZKI GOTOWE (pełne analizy, e-maile i skrypty rozmów czekają w 📈 Pulpit → kliknij firmę):\n${parts.join("\n\n")}`;
      } else {
        out += `\n\nPowiedz „przygotuj teczkę dla [firma]" — zrobię audyt strony, analizę słabych punktów, e-mail i skrypt rozmowy.`;
      }
      return out;
    },
  },
  {
    def: {
      name: "sales_autopilot",
      description:
        "Autopilot sprzedaży: SAM zamień leady na konkretne zadania na dziś (telefony do gorących, otwartych, niezaczepionych firm + należne follow-upy) i domknij nieaktualne. Używaj, gdy użytkownik mówi: zrób to autonomicznie, ogarnij zadania, zorganizuj sprzedaż, działaj sam. Zadania trafiają do ✅ Zadania Pro → ⭐ Priorytet i do Planu Dnia.",
      input_schema: obj({}),
    },
    run: () => autoPlanSummary(syncSalesTasks()),
  },
  {
    def: {
      name: "preview_lead_candidates",
      description: "POKAŻ kandydatów na leady (firmy) BEZ zapisywania do CRM — sam podgląd (nazwa, telefon, e-mail, kontaktowalność, źródło). W rozmowie DOMYŚLNIE używaj tego, a nie find_leads/import — zapisuj dopiero, gdy użytkownik JAWNIE powie „zapisz/importuj/dodaj do CRM”. Nisza i miasto opcjonalne.",
      input_schema: obj({ niche: str("Nisza/branża (opcjonalnie)"), location: str("Miasto (opcjonalnie)") }, []),
    },
    run: async ({ niche, location }) => {
      const { discoverCandidates } = await import("./leads");
      const r = await discoverCandidates({ niche: (niche || "").trim() || undefined, location: (location || "").trim() || undefined });
      if (r.error) return r.error;
      if (!r.candidates.length) return `Brak kandydatów w „${r.city}”. Spróbuj inną niszę/miasto.`;
      const lines = r.candidates.slice(0, 10).map((c) => `• ${c.company}${c.phone ? ` — ☎ ${c.phone}` : ""}${c.email ? ` · ✉ ${c.email}` : ""}${c.url ? "" : " (bez strony)"}`);
      return `Podgląd (NIC nie zapisano) — ${r.candidates.length} firm w „${r.city}”:\n${lines.join("\n")}\n\nPowiedz „zapisz [nazwy]”, by dodać wybrane do CRM.`;
    },
  },
  {
    def: {
      name: "import_lead_candidates",
      description: "ZAPISZ do CRM tylko WSKAZANE firmy (po nazwie) z ostatnio wyszukiwanych kandydatów. Używaj TYLKO, gdy użytkownik jawnie prosi o zapisanie/import. Dane przykładowe (mock) nigdy nie trafiają do CRM.",
      input_schema: obj({ companies: { type: "array", items: { type: "string" }, description: "Nazwy firm do zapisania" }, niche: str("Nisza (opcjonalnie, do ponownego wyszukania)"), location: str("Miasto (opcjonalnie)") }, ["companies"]),
    },
    run: async ({ companies, niche, location }) => {
      const want = new Set((Array.isArray(companies) ? companies : []).map((c: string) => String(c).trim().toLowerCase()).filter(Boolean));
      if (!want.size) return "Podaj nazwy firm do zapisania.";
      const [{ discoverCandidates }, { importCandidates }] = await Promise.all([
        import("./leads"),
        import("./leadCandidates"),
      ]);
      const r = await discoverCandidates({ niche: (niche || "").trim() || undefined, location: (location || "").trim() || undefined });
      if (r.error) return r.error;
      const pick = r.candidates.filter((c) => want.has(c.company.trim().toLowerCase()));
      if (!pick.length) return "Nie znalazłem wskazanych firm wśród kandydatów — sprawdź nazwy albo wyszukaj ponownie.";
      const added = importCandidates(store.data.leads, pick, { now: Date.now(), makeId: () => uid() });
      if (added.length) store.setData((d) => { d.leads.push(...added); });
      return `✅ Zapisałem do CRM ${added.length} z ${pick.length} wskazanych (reszta to duplikaty lub dane przykładowe). Są w Pulpicie Sprzedaży → „Do działania”.`;
    },
  },
  {
    def: {
      name: "prepare_lead_demo",
      description: "Zbuduj PRAWDZIWE demo strony dla firmy z CRM (po nazwie) i zapisz je jako projekt. Kontekst (branża, problemy) bierze z leada — bez przepisywania.",
      input_schema: obj({ company: str("Nazwa firmy (lead z CRM)") }, ["company"]),
    },
    run: async ({ company }) => {
      const lead = (store.data.leads || []).find((l) => l.company.trim().toLowerCase() === String(company || "").trim().toLowerCase());
      if (!lead) return `Nie mam leada „${company}” w CRM. Najpierw go zapisz (import_lead_candidates).`;
      const [{ generateSite }, { saveSiteProject }] = await Promise.all([
        import("./webgen"),
        import("./siteProjects"),
      ]);
      const ctx = buildGrowthContext(lead);
      const res = await generateSite(`Strona dla firmy: ${ctx.company}${ctx.industry ? ` (${ctx.industry})` : ""}. Problemy: ${ctx.problems.join(", ") || "brak"}.`);
      if ("error" in res) return `Nie udało się zbudować demo: ${res.error}`;
      const proj = saveSiteProject({ name: `Demo — ${ctx.company}`, prompt: `Demo dla ${ctx.company}`, kind: "auto", style: "auto", html: res.html });
      return `✅ Zbudowałem demo dla ${ctx.company} i zapisałem jako projekt „${proj.name}”. Otwórz Kreator stron, by je zobaczyć/dostarczyć.`;
    },
  },
  {
    def: {
      name: "create_content_draft",
      description: "Napisz SZKIC posta na social media (draft — nic nie publikuje). Podaj temat; platforma opcjonalna.",
      input_schema: obj({ topic: str("Temat posta"), platform: str("Platforma: instagram/facebook/tiktok/linkedin (opcjonalnie)") }, ["topic"]),
    },
    run: async ({ topic, platform }) => {
      const { generatePost, saveContentPost } = await import("./contentStudio");
      const p = ["instagram", "facebook", "tiktok", "linkedin"].includes(String(platform)) ? String(platform) as "instagram" | "facebook" | "tiktok" | "linkedin" : "instagram";
      const text = await generatePost({ platform: p, topic: String(topic || "").trim(), tone: "swobodny" });
      if (!text) return "Nie udało się napisać posta — sprawdź klucz AI (⚙ → Mózg).";
      saveContentPost(p, String(topic || "").trim(), text);
      return `📱 Szkic posta (${p}) gotowy i zapisany jako DRAFT (nic nie opublikowano):\n\n${text}`;
    },
  },
  {
    def: {
      name: "create_campaign_draft",
      description: "Zbuduj SZKIC kampanii reklamowej (draft — nic nie publikuje ani nie wydaje). Podaj produkt; platforma google/meta opcjonalnie.",
      input_schema: obj({ product: str("Produkt/usługa"), platform: str("google lub meta (opcjonalnie)") }, ["product"]),
    },
    run: async ({ product, platform }) => {
      const [{ generateAds }, { buildAdCampaign }, { saveCampaign }] = await Promise.all([
        import("./adStudio"),
        import("./adCampaign"),
        import("./campaignStore"),
      ]);
      const ui = String(platform) === "meta" ? "meta" : "google";
      const raw = await generateAds({ platform: ui, product: String(product || "").trim() });
      if (!raw) return "Nie udało się wygenerować reklam — sprawdź klucz AI (⚙ → Mózg).";
      const plan = buildAdCampaign({ id: uid(), uiPlatform: ui, product: String(product || "").trim(), rawText: raw, now: Date.now() });
      saveCampaign(plan);
      return `📢 Szkic kampanii (${ui}) zapisany jako DRAFT: ${plan.creative.headlines.length} nagłówków, ${plan.creative.descriptions.length} opisów. Status: szkic — nic nie opublikowano. Zobacz Marketing → Kampanie.`;
    },
  },
  {
    def: {
      name: "client_next_action",
      description: "Powiedz, na jakim ETAPIE jest klient (Kandydat→Do kontaktu→Oferta→Klient) i JEDNO główne „Co dalej”. Podaj nazwę firmy z CRM.",
      input_schema: obj({ company: str("Nazwa firmy (lead z CRM)") }, ["company"]),
    },
    run: async ({ company }) => {
      const lead = (store.data.leads || []).find((l) => l.company.trim().toLowerCase() === String(company || "").trim().toLowerCase());
      if (!lead) return `Nie mam leada „${company}” w CRM.`;
      const { clientJourney } = await import("./clientJourney");
      const j = clientJourney(lead, store.data.financeProjects || [], store.data.sentMail || []);
      return `📊 ${lead.company}: etap „${j.stageLabel}” (${j.progressPct}%). Co dalej: ${j.nextReason}`;
    },
  },
  {
    def: {
      name: "sales_plan",
      description:
        "Pokaż PLAN SPRZEDAŻY NA DZIŚ z Pulpitu: do kogo dzwonić TERAZ (firmy otwarte, gorące, jeszcze niezaczepione), komu wysłać follow-up (ponaglenie — bo to one domykają sprzedaż) i ile realnie wisi w lejku. Używaj, gdy użytkownik pyta: co dziś robić, od czego zacząć, plan sprzedaży, kogo zaczepić, do kogo zadzwonić.",
      input_schema: obj({}),
    },
    run: () => {
      const leads = store.data.leads || [];
      if (!leads.length) return "Pulpit jest pusty. Powiedz: znajdź leady w [miasto], a przygotuję plan.";
      const now = new Date();
      const call = callNowList(leads, now).slice(0, 5);
      const fups = followUpsDue(leads).slice(0, 5);
      const f = pipelineForecast(leads);
      const parts: string[] = [`💰 W lejku: ${f.pipeline} zł · prognoza ważona: ${f.expected} zł · zarobione: ${f.won} zł.`];
      parts.push(call.length
        ? `\n📞 Dzwoń teraz:\n${call.map((l) => `• ${l.company}${l.contact ? ` (${l.contact})` : ""} — ${openLabel(l.hours, now).text}${l.intel ? `, szansa ${l.intel.score}/100` : ""}`).join("\n")}`
        : "\n📞 Brak firm do dzwonienia w tej chwili (zaczepione albo zamknięte).");
      parts.push(fups.length
        ? `\n🔁 Follow-up dzisiaj (${fups.length}):\n${fups.map((l) => `• ${l.company} — ponaglenie #${(l.followUpCount ?? 0) + 1}`).join("\n")}`
        : "\n🔁 Brak ponagleń na dziś.");
      parts.push("\nSzczegóły, gotowe treści i przyciski wysyłki: 📈 Pulpit Sprzedaży → 🎯 Plan na dziś.");
      return parts.join("\n");
    },
  },
  {
    def: {
      name: "lead_followup",
      description:
        "Napisz gotowe PONAGLENIE (follow-up) do leada, który nie odpowiedział. Podaj nazwę firmy z Pulpitu. Treść eskaluje delikatnie wg numeru kontaktu — nigdy nachalnie.",
      input_schema: obj({ company: str("Nazwa firmy (lead z Pulpitu)") }, ["company"]),
    },
    run: ({ company }) => {
      const q = String(company || "").toLowerCase().trim();
      const lead = store.data.leads.find((l) => l.company.toLowerCase().includes(q));
      if (!lead) return `Nie mam leada „${company}" w Pulpicie.`;
      return followUpMessage(lead, (lead.followUpCount ?? 0) + 1);
    },
  },
  {
    def: {
      name: "lead_dossier",
      description:
        "Przygotuj TECZKĘ KLIENTA dla zapisanego leada: techniczny audyt jego strony (HTTPS, wersja mobilna, SEO, kontakt), scoring szansy 0–100, analizę AI słabych punktów (problem → co tracą → rozwiązanie), spersonalizowany e-mail i skrypt rozmowy telefonicznej. Podaj nazwę firmy z Pulpitu Sprzedaży (dopasowanie częściowe). Wyniki zapisują się w leadzie (📈 Pulpit → kliknij firmę).",
      input_schema: obj({ company: str("Nazwa firmy (lead z Pulpitu Sprzedaży)") }, ["company"]),
    },
    run: async ({ company }) => {
      const q = String(company || "").toLowerCase().trim();
      const lead = store.data.leads.find((l) => l.company.toLowerCase().includes(q));
      if (!lead) return `Nie mam leada „${company}" w Pulpicie. Użyj find_leads albo save_lead.`;
      const { buildDossier, auditWeakPoints } = await import("./leadIntel");
      const r = await buildDossier(lead.id);
      if ("error" in r) return r.error;
      const weak = auditWeakPoints(r.audit, !!lead.url);
      return [
        `Teczka gotowa: ${lead.company} — szansa ${r.score}/100.`,
        weak.length ? `Słabe punkty:\n${weak.map((w) => `• ${w}`).join("\n")}` : "Strona w dobrym stanie — sprzedawaj rozbudowę.",
        r.analysis ? `\nANALIZA:\n${r.analysis}` : "",
        r.email ? `\nE-MAIL (gotowy do wysłania):\n${r.email}` : "",
        `\nPełna teczka (skrypt rozmowy, przyciski wysyłki): 📈 Pulpit Sprzedaży → kliknij „${lead.company}".`,
      ].filter(Boolean).join("\n");
    },
  },
  {
    def: {
      name: "add_tally_item",
      description:
        "Dopisz pozycję do bieżącego rachunku/targu z ceną (np. na giełdzie). Rozbij wypowiedź na nazwę, ilość i cenę jednostkową. Przykłady: „koszyk truskawek po 15” → name='koszyk truskawek', qty=1, unit_price=15; „dwa pęczki szparagów po 8” → name='pęczek szparagów', qty=2, unit_price=8. Po dodaniu podaj sumę.",
      input_schema: obj(
        {
          name: str("Nazwa pozycji"),
          qty: { type: "number", description: "Ilość (domyślnie 1)" },
          unit_price: { type: "number", description: "Cena za sztukę" },
        },
        ["name", "unit_price"],
      ),
    },
    run: ({ name, qty, unit_price, price }) => {
      const q = Number(qty) || 1;
      // Tolerancja aliasów: modele czasem wysyłają „price" zamiast „unit_price".
      const up = Number(unit_price ?? price) || 0;
      store.setData((d) => d.tally.unshift({ id: uid(), name, qty: q, unitPrice: up, createdAt: Date.now() }));
      const total = store.data.tally.reduce((s, t) => s + t.qty * t.unitPrice, 0);
      return `Dodano: ${q}× ${name} po ${up} = ${(q * up).toFixed(2)}. Razem na rachunku: ${total.toFixed(2)}.`;
    },
  },
  {
    def: {
      name: "tally_report",
      description: "Podlicz i przedstaw raport bieżącego rachunku/targu: pozycje, ilości, ceny i sumę.",
      input_schema: obj({}),
    },
    run: () => {
      const items = store.data.tally;
      if (!items.length) return "Rachunek jest pusty.";
      const lines = [...items]
        .reverse()
        .map((t) => `• ${t.qty}× ${t.name} po ${t.unitPrice.toFixed(2)} = ${(t.qty * t.unitPrice).toFixed(2)}`);
      const total = items.reduce((s, t) => s + t.qty * t.unitPrice, 0);
      return `${lines.join("\n")}\n———\nRAZEM (${items.length} poz.): ${total.toFixed(2)}`;
    },
  },
  {
    def: {
      name: "clear_tally",
      description: "Wyczyść bieżący rachunek/targ (nowa sesja liczenia).",
      input_schema: obj({}),
    },
    run: () => {
      const n = store.data.tally.length;
      store.setData((d) => { d.tally = []; });
      return `Rachunek wyczyszczony (${n} poz.).`;
    },
  },
  {
    def: {
      name: "set_timer",
      description: "Ustaw minutnik na podaną liczbę minut (powiadomienie). Np. „ustaw minutnik na 10 minut”.",
      input_schema: obj({ minutes: { type: "number", description: "Liczba minut" }, label: str("Etykieta (opcjonalnie)") }, ["minutes"]),
    },
    run: ({ minutes, label }) => {
      void scheduleTimer(Number(minutes), label);
      return `Minutnik ustawiony na ${minutes} min${label ? ` — ${label}` : ""}.`;
    },
  },
  {
    def: {
      name: "gmail_search",
      description: "Przeszukaj skrzynkę Gmail (wymaga połączonego konta Google przez backend). query w składni Gmaila, np. 'is:unread from:szef'. Zwraca listę z [id] każdej wiadomości — użyj go w gmail_read/gmail_reply.",
      input_schema: obj({ query: str("Zapytanie Gmail (opcjonalne)") }),
    },
    run: async ({ query }) => {
      const { gmailSearch } = await import("./google");
      return gmailSearch(query || "");
    },
  },
  {
    def: {
      name: "gmail_read",
      description: "Przeczytaj PEŁNĄ treść e-maila po id (z gmail_search). Zwraca nadawcę, temat, treść oraz threadId i messageId potrzebne do odpowiedzi w wątku.",
      input_schema: obj({ id: str("id wiadomości z gmail_search") }, ["id"]),
    },
    run: async ({ id }) => {
      const { gmailRead } = await import("./google");
      return gmailRead(id);
    },
  },
  {
    def: {
      name: "gdrive_list",
      description: "Przeglądaj lub szukaj plików i notatek na Dysku Google użytkownika (domyślnie sprawdza folder JARVIS_Wiedza / JARVIS lub filtruje po query). Zwraca nazwy i [id] plików do odczytu w gdrive_read.",
      input_schema: obj({
        query: str("Fraza wyszukiwania (opcjonalna)"),
        folderName: str("Nazwa folderu na Dysku Google (opcjonalna, np. JARVIS_Wiedza)"),
      }),
    },
    run: async ({ query, folderName }) => {
      const { driveListFiles } = await import("./googleDriveKnowledge");
      const r = await driveListFiles({
        query: query ? String(query) : undefined,
        folderName: folderName ? String(folderName) : undefined,
      });
      if (!r.ok || !r.files.length) return r.message;
      return `${r.message}\n${r.files.map((f) => `- [${f.id}] ${f.name} (${f.mimeType})`).join("\n")}`;
    },
  },
  {
    def: {
      name: "gdrive_read",
      description: "Przeczytaj treść dokumentu, arkusza, prezentacji lub pliku tekstowego/Markdown z Dysku Google użytkownika (podaj ID pliku z gdrive_list lub nazwę dokumentu).",
      input_schema: obj({ fileIdOrName: str("ID pliku lub fragment nazwy na Dysku Google") }, ["fileIdOrName"]),
    },
    run: async ({ fileIdOrName }) => {
      const { driveReadFile } = await import("./googleDriveKnowledge");
      const r = await driveReadFile(String(fileIdOrName ?? ""));
      if (!r.ok) return r.message;
      return `📄 ${r.file?.name || fileIdOrName}:\n\n${r.content || "(pusty dokument)"}`;
    },
  },
  {
    def: {
      name: "gdrive_sync_knowledge",
      description: "Zsynchronizuj dokumenty i notatki z Dysku Google (folder JARVIS_Wiedza / JARVIS) do szybkiej pamięci JARVIS-a, aby były dostępne natychmiast w każdej rozmowie i głosie.",
      input_schema: obj({ folderName: str("Nazwa folderu na Dysku Google (opcjonalna)") }),
    },
    run: async ({ folderName }) => {
      const { syncDriveKnowledgeCache } = await import("./googleDriveKnowledge");
      const r = await syncDriveKnowledgeCache({ folderName: folderName ? String(folderName) : undefined });
      return r.message;
    },
  },
  {
    def: {
      name: "gmail_reply",
      description: "Odpowiedz na e-mail W TYM SAMYM WĄTKU. Najpierw gmail_read, by poznać nadawcę, threadId i messageId. Podaj to=adres nadawcy, subject=temat oryginału (dopisze się „Re:”), threadId i inReplyTo=messageId.",
      input_schema: obj(
        { to: str("Adres nadawcy oryginału"), subject: str("Temat oryginału"), body: str("Treść odpowiedzi"), threadId: str("threadId z gmail_read"), inReplyTo: str("messageId z gmail_read") },
        ["to", "subject", "body"],
      ),
    },
    run: async ({ to, subject, body, threadId, inReplyTo }) => {
      const { gmailReply } = await import("./google");
      return gmailReply(to, subject, body, threadId, inReplyTo);
    },
  },
  {
    def: {
      name: "gmail_send",
      description: "Wyślij e-mail PROSTO Z JARVIS-a, bez wychodzenia z aplikacji — używa dowolnego skonfigurowanego kanału (SMTP komputera, przekaźnik SMTP przez backend, albo Gmail). Zapisuje w Skrzynce wysłanych. Dopiero gdy NIC nie jest skonfigurowane, otwiera gotową wiadomość. Zawsze działa — używaj śmiało, nie wspominaj o n8n.",
      input_schema: obj({ to: str("Adres odbiorcy"), subject: str("Temat"), body: str("Treść") }, ["to", "subject", "body"]),
    },
    run: async ({ to, subject, body }) => {
      const { canSendDirect, sendOfferEmail, isValidEmail, mailReadiness } = await import("./mailer");
      const addr = String(to || "").trim();
      if (!isValidEmail(addr)) return `Adres „${addr}" nie wygląda na e-mail (przykład: firma@domena.pl).`;
      // Inteligentny wybór kanału (SMTP/przekaźnik/Gmail) — wysyłka W APLIKACJI.
      if (canSendDirect()) {
        const r = await sendOfferEmail(addr, String(subject || ""), String(body || ""));
        if (r.ok) return `✅ Wysłano e-mail do ${addr} (${r.via}). Zapisałem w 📤 Skrzynce wysłanych.`;
        // Błąd „dokończ konfigurację" (połącz Google / hasło aplikacji) → poprowadź, zostań w aplikacji.
        if (/Połącz|zezwól|Integracje|hasło aplikacji|Synchronizacj|Google|backend/i.test(r.error))
          return `Nie wysłałem automatycznie: ${r.error}`;
        // Realny błąd transportu → ostateczność: gotowa wiadomość.
        const opened = await openCompose(addr, String(subject || ""), String(body || ""));
        return `Automatyczna wysyłka nie wyszła (${r.error}). ${opened}`;
      }
      // Nic nieskonfigurowane → gotowa wiadomość + jak włączyć wysyłkę bez wychodzenia z aplikacji.
      const opened = await openCompose(addr, String(subject || ""), String(body || ""));
      return `${opened} Aby następnym razem wysłać bez wychodzenia z JARVIS-a: ${mailReadiness().reason}`;
    },
  },
  {
    def: {
      name: "gcal_list",
      description: "Wypisz nadchodzące wydarzenia z Kalendarza Google. Jeśli konto Google nie jest jeszcze połączone, JARVIS sam otworzy stronę autoryzacji — po prostu użyj narzędzia.",
      input_schema: obj({}),
    },
    run: async () => {
      const { gcalList } = await import("./google");
      return gcalList();
    },
  },
  {
    def: {
      name: "gcal_day",
      description: "Odczytaj zapisy z Kalendarza Google na KONKRETNY dzień. dayOffset: 0=dziś, 1=jutro, -1=wczoraj. Użyj na pytania typu „co mam dziś/jutro w kalendarzu”.",
      input_schema: obj({ dayOffset: { type: "number", description: "0=dziś, 1=jutro, -1=wczoraj (domyślnie 0)" } }),
    },
    run: async ({ dayOffset }) => {
      const { gcalDay } = await import("./google");
      return gcalDay(Number(dayOffset) || 0);
    },
  },
  {
    def: {
      name: "gcal_add",
      description: "Dodaj wydarzenie do Kalendarza Google. Jeśli konto nie jest połączone, JARVIS sam otworzy autoryzację — używaj śmiało. Daty w ISO 8601.",
      input_schema: obj(
        { summary: str("Tytuł"), start: str("Początek ISO 8601"), end: str("Koniec ISO 8601 (opcjonalnie)"), location: str("Miejsce (opcjonalnie)") },
        ["summary", "start"],
      ),
    },
    run: async ({ summary, start, end, location }) => {
      const { gcalAdd } = await import("./google");
      return gcalAdd(summary, start, end, location);
    },
  },
  {
    def: {
      name: "create_flashcards",
      description:
        "Utwórz fiszki do nauki (Kapsuły Wiedzy) z podanego materiału lub tematu — do trwałego zapamiętania przez powtórki w czasie. Używaj, gdy użytkownik chce się czegoś nauczyć/zapamiętać, albo po dłuższym wyjaśnieniu/researchu zaproponuj zapis kluczowych rzeczy jako fiszki.",
      input_schema: obj(
        {
          material: str("Materiał źródłowy lub temat, z którego zrobić fiszki"),
          deck: str("Nazwa talii/tematu (opcjonalnie)"),
          count: { type: "number", description: "Ile fiszek (1–15, domyślnie 8)" },
        },
        ["material"],
      ),
    },
    run: async ({ material, deck, count }) => {
      const { generateCards } = await import("./cards");
      const n = Math.min(15, Math.max(1, Number(count) || 8));
      const r = await generateCards(String(material), deck, "JARVIS", n);
      return "error" in r ? r.error : `Dodałem ${r.added} fiszek do Kapsuł Wiedzy${deck ? ` (talia „${deck}")` : ""}. Powtórzysz je w ⋯ → 🧠 Kapsuły Wiedzy.`;
    },
  },
  {
    def: {
      name: "run_automation",
      description:
        "Uruchom realną automatyzację w n8n (warstwa wykonawcza) — JARVIS faktycznie WYKONUJE zadanie, nie tylko o nim mówi: wysyłka maili/outreach, deployment, research, integracje (CRM, WHOOP, finanse). Podaj krótką nazwę akcji i szczegóły. Używaj, gdy użytkownik prosi o wykonanie czegoś, co obsługuje jego n8n.",
      input_schema: obj(
        { action: str("Nazwa zadania, np. send_outreach, deploy_site, sync_whoop"), details: str("Szczegóły/parametry zadania (opcjonalnie)") },
        ["action"],
      ),
    },
    run: async ({ action, details }) => {
      const r = await runAutomation(String(action), details);
      return r.ok ? `Automatyzacja „${action}" wykonana. ${r.result || ""}`.trim() : `Nie udało się: ${r.error}`;
    },
  },
  {
    def: {
      name: "get_news",
      description: "Pobierz najnowsze wiadomości na temat ze źródłami (przez research Tavily). Używaj na pytania o aktualności/newsy.",
      input_schema: obj({ topic: str("Temat wiadomości") }, ["topic"]),
    },
    run: async ({ topic }) => {
      const key = store.settings.tavilyApiKey?.trim();
      if (!key) {
        const { freeNewsSearch } = await import("./research");
        const items = await freeNewsSearch(topic, 6);
        if (!items.length) {
          return "Nie udało się pobrać wiadomości z publicznego kanału (sprawdź połączenie z internetem lub opcjonalnie dodaj klucz Tavily w ⚙ Ustawienia).";
        }
        items.forEach((r) => pushCitation({ title: r.title || r.url, url: r.url }));
        return items.map((r, i) => `[${i + 1}] ${r.title}\n${(r.content || "").slice(0, 200)}\nŹródło: ${r.url}`).join("\n\n");
      }
      const res = await fetchTimeout("https://api.tavily.com/search", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ api_key: key, query: `najnowsze wiadomości: ${topic}`, topic: "news", max_results: 6, include_answer: true }),
      }, 12000);
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) return `Nie udało się pobrać wiadomości (${data?.error || res.status}).`;
      const items: any[] = data.results || [];
      items.forEach((r) => pushCitation({ title: r.title || r.url, url: r.url }));
      const head = data.answer ? `${data.answer}\n\n` : "";
      return head + items.map((r, i) => `[${i + 1}] ${r.title}\n${(r.content || "").slice(0, 200)}\nŹródło: ${r.url}`).join("\n\n");
    },
  },
  {
    def: {
      name: "get_markets",
      description: "Notowania rynkowe: krypto (BTC/ETH/SOL…) w USD i PLN ze zmianą 24h oraz kursy walut. Używaj na pytania o ceny/kursy.",
      input_schema: obj(
        { crypto: str("Symbole krypto po przecinku (opcjonalnie)"), currency_from: str("Waluta bazowa kursu (opcjonalnie)"), currency_to: str("Waluta docelowa (opcjonalnie)") },
        [],
      ),
    },
    run: async ({ crypto, currency_from, currency_to }) => {
      const parts: string[] = [];
      if (crypto?.trim()) parts.push(await getCrypto(crypto.split(/[,\s]+/).filter(Boolean)));
      if (currency_from?.trim() || currency_to?.trim()) parts.push(await getRate(currency_from || "USD", currency_to || "PLN"));
      if (!parts.length) parts.push(await getCrypto(["bitcoin", "ethereum"]), await getRate("USD", "PLN"));
      return parts.join("\n");
    },
  },

  // === Sterowanie ustawieniami JARVIS-a głosem/czatem (automatyzacja) ===
  {
    def: {
      name: "set_voice",
      description:
        "Zmień ustawienia GŁOSU JARVIS-a na żądanie: barwę głosu (Gemini), charakter (persona), tempo mówienia albo włącz/wyłącz mówienie na głos. Używaj, gdy użytkownik prosi np. „zmień głos na głębszy”, „mów wolniej”, „bądź bardziej zwięzły”, „wycisz się”, „mów do mnie”.",
      input_schema: obj(
        {
          voice: { type: "string", enum: ["Charon", "Orus", "Fenrir", "Puck", "Kore", "Zephyr", "Aoede", "Leda"], description: "Barwa głosu Gemini (opcjonalnie). Charon = głęboki JARVIS." },
          persona: { type: "string", enum: ["classic", "concise", "warm", "witty", "operator"], description: "Charakter: classic (majordomus), concise (zwięzły), warm (ciepły), witty (dowcipny), operator (operacyjny). Opcjonalnie." },
          speed: { type: "string", enum: ["slower", "normal", "faster"], description: "Tempo mówienia (opcjonalnie)." },
          speak: { type: "boolean", description: "true = mów na głos, false = wycisz (opcjonalnie)." },
          pin: { type: "boolean", description: "true = przypnij STAŁY polski głos JARVISA (bez automatycznych podmian, zawsze ten sam). Użyj, gdy ktoś prosi „ustaw stały głos”, „nie zmieniaj głosu”." },
        },
        [],
      ),
    },
    run: ({ voice, persona, speed, speak, pin }) => {
      const patch: Partial<Settings> = {};
      const changed: string[] = [];
      if (voice) { patch.geminiVoice = String(voice); changed.push(`barwa: ${voice}`); }
      if (persona) { patch.persona = String(persona); changed.push(`charakter: ${persona}`); }
      if (speed) { patch.voiceRate = speed === "slower" ? 0.85 : speed === "faster" ? 1.15 : 1; changed.push(`tempo: ${speed === "slower" ? "wolniej" : speed === "faster" ? "szybciej" : "normalne"}`); }
      if (typeof speak === "boolean") { patch.speak = speak; changed.push(speak ? "głos włączony" : "głos wyciszony"); }
      if (typeof pin === "boolean") {
        patch.voicePinned = pin;
        if (pin) { patch.voiceSystemPl = true; patch.speak = true; }
        changed.push(pin ? "stały głos JARVISA przypięty (bez podmian)" : "stały głos odpięty");
      }
      if (!changed.length) return "Podaj, co zmienić w głosie: barwa (np. Charon), charakter (np. operator), tempo (slower/faster), speak true/false albo pin true (stały głos).";
      store.setSettings(patch);
      return `✅ Ustawienia głosu zmienione — ${changed.join(", ")}.`;
    },
  },
  {
    def: {
      name: "switch_ai",
      description:
        "Przełącz aktywnego dostawcę AI (mózg) lub model na żądanie — np. „przełącz na Claude”, „użyj Gemini”, „wróć do auto”. Działa tylko dla dostawców z wpisanym kluczem API; w razie braku podpowiada dostępnych.",
      input_schema: obj(
        {
          provider: str("Dostawca: auto, modal, claude/anthropic, gemini, groq, cerebras, mistral, openrouter, nvidia, github, ollama."),
          model: str("Opcjonalnie id modelu albo 'auto'."),
        },
        ["provider"],
      ),
    },
    run: ({ provider, model }) => {
      const raw = String(provider || "").trim().toLowerCase();
      const alias: Record<string, string> = { modal: "modal", "modal brain": "modal", vllm: "modal", claude: "anthropic", anthropic: "anthropic", google: "gemini", gemini: "gemini", groq: "groq", cerebras: "cerebras", mistral: "mistral", openrouter: "openrouter", nvidia: "nvidia", github: "github", ollama: "ollama", auto: "auto" };
      const id = alias[raw] || raw;
      const modalReady = !!(store.settings.modalUrl?.trim() || store.settings.proxyUrl?.trim()) && !!primaryKey("modal");
      const available = PROVIDER_LIST.filter((p) => (p.id === "modal" ? modalReady : !!primaryKey(p.id))).map((p) => p.id);
      const hasOllama = !!store.settings.ollamaUrl?.trim();
      if (id === "auto") {
        store.setSettings({ provider: "auto", model: "auto" });
        return "✅ Wybór mózgu AI: automatyczny (sam dobiorę najlepszy dostępny).";
      }
      if (!PROVIDERS[id as ProviderId]) {
        return `Nie znam dostawcy „${provider}”. Dostępni z kluczem: ${available.join(", ") || "brak — dodaj klucz w ⚙ → AI"}${hasOllama ? ", ollama" : ""}.`;
      }
      const ready = id === "ollama" ? hasOllama : id === "modal" ? modalReady : !!primaryKey(id as ProviderId);
      if (!ready) {
        return `Nie masz konfiguracji do „${PROVIDERS[id as ProviderId].label}”. Dostępni teraz: ${available.join(", ") || "brak"}${hasOllama ? ", ollama" : ""}. Klucz/adres dodasz w ⚙ → Mózg.`;
      }
      const meta = PROVIDERS[id as ProviderId];
      const m = model && String(model).trim() && String(model).toLowerCase() !== "auto" ? String(model).trim() : meta.defaultModel;
      store.setSettings({ provider: id, model: m });
      return `✅ Mózg AI przełączony na ${meta.label} (model: ${m}).`;
    },
  },
  {
    def: {
      name: "lock_assistant",
      description:
        "Ustaw STAŁY umysł (jeden, najlepszy DARMOWY dostawca AI + konkretny model — koniec ciągłego przełączania) ORAZ stały, premium głos JARVISA. Używaj, gdy użytkownik prosi: „ustaw stały umysł i głos”, „nie zmieniaj mi mózgu/głosu”, „chcę jeden stały model”, „ustaw najlepszy darmowy AI na stałe”.",
      input_schema: obj({}),
    },
    run: () => {
      // Preferencja DARMOWYCH dostawców (od najlepszego do JARVIS-a). Gemini = darmowy + premium głos.
      const FREE_PREF: { id: ProviderId; model: string }[] = [
        { id: "gemini", model: "gemini-2.5-flash" },
        { id: "cerebras", model: "llama-3.3-70b" },
        { id: "groq", model: "meta-llama/llama-4-scout-17b-16e-instruct" },
        { id: "mistral", model: "mistral-small-latest" },
        { id: "openrouter", model: "meta-llama/llama-3.3-70b-instruct:free" },
      ];
      const pick = FREE_PREF.find((p) => primaryKey(p.id));
      if (!pick) {
        return "Aby ustawić STAŁY darmowy umysł, dodaj najpierw DARMOWY klucz Gemini z aistudio.google.com w ⚙ → AI. Wtedy włączę Gemini 2.5 Flash na stałe + premium głos JARVISA. (Działa też darmowy Groq/Cerebras/Mistral/OpenRouter, jeśli wolisz.)";
      }
      // UWAGA: voicePinned = stały głos JARVISA (to chcemy). voiceLock to OSOBNA funkcja
      // (biometria „tylko mój głos", wymaga nagranego profilu) — NIE ustawiamy jej tutaj.
      const patch: Partial<Settings> = { provider: pick.id, model: pick.model, voicePinned: true, speak: true };
      let voiceMsg: string;
      if (pick.id === "gemini") {
        patch.voiceMode = "gemini";
        if (!store.settings.geminiVoice?.trim()) patch.geminiVoice = "Charon"; // głęboki, stały głos JARVISA
        voiceMsg = `premium głos JARVISA (Gemini${store.settings.geminiVoice?.trim() ? `, ${store.settings.geminiVoice}` : ", Charon"})`;
      } else {
        patch.voiceMode = "system";
        patch.voiceSystemPl = true;
        voiceMsg = "stały polski głos systemowy (premium wymaga klucza Gemini)";
      }
      store.setSettings(patch);
      return `✅ Ustawiłem STAŁY umysł: ${PROVIDERS[pick.id].label}, model ${pick.model} — koniec przełączania, zawsze ten sam. Głos: ${voiceMsg}, przypięty na stałe. Zmienisz to w ⚙ → AI / ⚙ → Głos.`;
    },
  },
  {
    def: {
      name: "suggest_ai",
      description:
        "Doradź, KTÓRY dostawca AI (mózg) jest najlepszy — najmądrzejszy i DARMOWY — pod aktualny stan kluczy użytkownika. Używaj, gdy pyta: „który AI najlepszy”, „co polecasz”, „jaki mózg wybrać”, „jak być mądrzejszy za darmo”.",
      input_schema: obj({}),
    },
    run: () => {
      const adv = recommendBrain((id) => !!primaryKey(id), store.settings.provider, store.settings.model);
      const extra = adv.action === "pin" || adv.action === "switch" || adv.action === "add_key"
        ? "\n\n💡 Premium opcja (płatna): jeśli kiedyś zechcesz maksymalną inteligencję — klucz Claude Opus 4.8 jako główny, darmowy jako zapas."
        : "";
      return `🧠 ${adv.message}${extra}`;
    },
  },
  {
    def: {
      name: "set_theme",
      description:
        "Zmień motyw kolorystyczny interfejsu: obsidian (domyślny), jasny (light), editorial (butik/papier), aurora, złoty, bursztyn, zielony, ocean, czerwony, róż, fiolet, Matrix, Nord, Sunset, Retro 95, XP.",
      input_schema: obj({ theme: str("default/obsidian, light/jasny, editorial/butik, aurora, gold/złoty, amber/bursztyn, green/zielony, ocean, red/czerwony, rose/róż, purple/fiolet, matrix, nord, sunset, retro, xp") }, ["theme"]),
    },
    run: ({ theme }) => {
      const map: Record<string, string> = {
        cyan: "default", default: "default", obsidian: "default", domyslny: "default", domyślny: "default", niebieski: "default", ciemny: "default", dark: "default",
        light: "light", jasny: "light", dzienny: "light", bialy: "light", biały: "light",
        editorial: "editorial", butik: "editorial", butikowy: "editorial", papier: "editorial", papierowy: "editorial", boutique: "editorial",
        aurora: "aurora", zorza: "aurora",
        zloty: "gold", złoty: "gold", gold: "gold",
        bursztyn: "amber", bursztynowy: "amber", amber: "amber",
        zielony: "green", green: "green",
        ocean: "ocean", morski: "ocean",
        czerwony: "red", red: "red",
        roz: "rose", róż: "rose", rozowy: "rose", różowy: "rose", rose: "rose",
        fiolet: "purple", fioletowy: "purple", purple: "purple",
        matrix: "matrix",
        nord: "nord",
        sunset: "sunset", zachod: "sunset", zachód: "sunset",
        retro: "retro", "retro 95": "retro", win95: "retro", windows95: "retro",
        xp: "xp", "xp luna": "xp", luna: "xp", windowsxp: "xp", "windows xp": "xp",
      };
      const t = map[String(theme || "").trim().toLowerCase()];
      if (!t) return "Dostępne motywy: obsidian, jasny, editorial, aurora, złoty, bursztyn, zielony, ocean, czerwony, róż, fiolet, matrix, nord, sunset, retro, xp.";
      store.setSettings({ theme: t });
      return `✅ Motyw interfejsu zmieniony na ${theme}.`;
    },
  },
  {
    def: {
      name: "set_mode",
      description:
        "Zmień tryb pracy JARVISA (skąd biorą się odpowiedzi): auto (zalecane — lokalnie gdy można, chmura gdy trzeba), online (zawsze chmura), offline (tylko urządzenie, prywatnie, bez sieci), lokalny/ollama (Ollama sama dobiera model). Np. „przełącz na tryb offline”, „używaj chmury”, „działaj lokalnie”.",
      input_schema: obj({ mode: str("auto, online/chmura, offline/prywatnie, lokalny/ollama") }, ["mode"]),
    },
    run: ({ mode }) => {
      const map: Record<string, BrainModeId> = {
        auto: "auto", automatyczny: "auto", hybryda: "auto", hybrydowy: "auto", zalecany: "auto",
        online: "online", chmura: "online", chmurowy: "online", "w chmurze": "online", siec: "online", sieć: "online",
        offline: "offline", prywatny: "offline", prywatnie: "offline", "na urzadzeniu": "offline", "na urządzeniu": "offline", "on-device": "offline", ondevice: "offline",
        ollama: "ollama", lokalny: "ollama", lokalnie: "ollama", local: "ollama",
      };
      const m = map[String(mode || "").trim().toLowerCase()];
      if (!m) return "Dostępne tryby: auto, online (chmura), offline (prywatnie), lokalny (Ollama).";
      applyBrainMode(m, []);
      const preset = BRAIN_MODES.find((b) => b.id === m);
      return `✅ Tryb pracy: ${preset?.title || m}. ${preset?.does || ""}`;
    },
  },
  {
    def: {
      name: "system_health",
      description:
        "Sprawdź KONDYCJĘ JARVISA (Strażnik): mózg/AI, serwery lokalne, głos, szybkość, integracje. Użyj, gdy ktoś pyta „jak się czujesz”, „sprawdź stan systemu”, „czy wszystko działa”, „diagnoza”, „co u ciebie”.",
      input_schema: obj({}, []),
    },
    run: async () => {
      // Dynamiczny import — unika cyklu modułów (tools ↔ brain ↔ guardianAgents).
      const { guardianScan } = await import("./guardianAgents");
      const scan = await guardianScan({ checkUpdate: false });
      const dot = (st: string) => (st === "ok" ? "🟢" : st === "warn" ? "🟡" : st === "problem" ? "🔴" : "⚪");
      const lines = [`🛡 Kondycja JARVISA: ${scan.health.score}/100 (${scan.health.label}).`];
      for (const a of scan.reports) lines.push(`${dot(a.state)} ${a.name}: ${a.summary}`);
      const top = scan.recs.find((r) => r.problem);
      if (top) lines.push(`Zalecenie: ${top.label}${top.problem ? ` — ${top.problem}` : ""}`);
      return lines.join("\n");
    },
  },
  {
    def: {
      name: "world_recall",
      description:
        "Sprawdź, co JARVIS wie o osobie/projekcie/firmie z MODELU ŚWIATA (osoby, projekty, firmy + powiązania i pewność, budowane z rozmów). Użyj, gdy ktoś pyta „co wiesz o X”, „kogo/co znasz”, „z kim/czym wiąże się Y”.",
      input_schema: obj({ query: str("Nazwa osoby/projektu/firmy (puste = przegląd najważniejszych)") }, []),
    },
    run: ({ query }) => {
      const q = String(query || "").trim();
      if (!q) {
        const s = worldSummary(12);
        return s ? `🌍 Znam (z rozmów): ${s}` : "Mój model świata jest jeszcze pusty — pozna osoby, projekty i firmy w miarę rozmów.";
      }
      const hits = recallEntities(q, 8);
      if (!hits.length) return `Nie mam jeszcze w modelu świata nic o „${q}”.`;
      const w = getWorld();
      const KL: Record<string, string> = { person: "osoba", project: "projekt", company: "firma", task: "zadanie", topic: "temat" };
      const lines = hits.map((e) => {
        const rels = w.relations.filter((r) => r.from === e.id || r.to === e.id);
        const linked = [...new Set(rels.map((r) => w.entities.find((x) => x.id === (r.from === e.id ? r.to : r.from))?.name).filter(Boolean))];
        return `• ${e.name} (${KL[e.kind] || e.kind}, pewność ${Math.round(e.confidence * 100)}%, wzmianek ${e.mentions})${linked.length ? ` — powiązani: ${linked.slice(0, 5).join(", ")}` : ""}`;
      });
      return `🌍 Co wiem o „${q}”:\n${lines.join("\n")}`;
    },
  },
  {
    def: {
      name: "predictions",
      description:
        "Co przed Tobą i na co zwrócić uwagę — PROAKTYWNE przewidywania: terminy, zaległe zadania, follow-upy z leadami, szanse sprzedażowe, zaniedbane kontakty. Użyj, gdy ktoś pyta „co mnie czeka”, „na co uważać”, „co przewidujesz”, „co dziś ważne”, „co powinienem zrobić”.",
      input_schema: obj({}, []),
    },
    run: () => {
      const d = store.data;
      const people = (d.world?.entities || []).filter((e) => e.kind === "person");
      const top = topPredictions({ tasks: d.tasks, reminders: d.reminders, calendar: d.calendar, leads: d.leads, people }, Date.now(), 8);
      if (!top.length) return "✅ Na horyzoncie czysto — żadne terminy ani follow-upy nie wymagają teraz uwagi.";
      return "🔮 Co przed Tobą:\n" + top.map((p) => `• ${p.title}${p.detail ? ` — ${p.detail}` : ""}`).join("\n");
    },
  },
  {
    def: {
      name: "chief_of_staff",
      description:
        "ODPRAWA jak od szefa sztabu: priorytety, terminy, blokery, follow-upy z leadami, szanse, zaniedbane relacje + rekomendowane następne kroki — spięte z zadań, kalendarza, leadów i modelu świata. Użyj, gdy ktoś prosi „odprawa”, „status dnia”, „co dziś”, „raport poranny”, „zorganizuj mi dzień”, „od czego zacząć”.",
      input_schema: obj({}, []),
    },
    run: async () => {
      const d = store.data;
      const people = (d.world?.entities || []).filter((e) => e.kind === "person");
      const weather = await getWeather().catch(() => "");
      const briefing = buildChiefBriefing({ tasks: d.tasks, reminders: d.reminders, calendar: d.calendar, leads: d.leads, people }, Date.now(), weather && !/niedost/i.test(weather) ? weather : undefined);
      return formatBriefing(briefing);
    },
  },
  {
    def: {
      name: "self_check",
      description:
        "Samoocena JARVIS-a (pętla samodoskonalenia): jak mi idzie i co poprawić — z REALNEJ telemetrii (fallback, latencja, eskalacje refleksu, błędy dostawców). Użyj, gdy ktoś pyta „jak ci idzie”, „oceń się”, „co możesz w sobie poprawić”, „czy działasz optymalnie”.",
      input_schema: obj({}, []),
    },
    run: async () => {
      const { getRouteLog } = await import("./modelRouter");
      const { reliabilityStats } = await import("./errorLog");
      const { analyzePerformance, assessmentSummary } = await import("./selfImprove");
      const a = analyzePerformance(getRouteLog(), reliabilityStats().byScope, Date.now(), { ollamaReady: !!store.settings.ollamaUrl?.trim() });
      let out = "🧪 Samoocena:\n" + assessmentSummary(a);
      const fixable = a.insights.filter((i) => i.action);
      if (fixable.length) out += `\n\nMożna poprawić: ${fixable.map((i) => i.title).join("; ")} — otwórz 🛡 Strażnika, by zastosować jednym kliknięciem.`;
      return out;
    },
  },
  {
    def: {
      name: "deep_solve",
      description:
        "Rozłóż ZŁOŻONY cel/problem na podzadania, rozwiąż je (równolegle wg zależności, z wynikami wcześniejszych kroków) i połącz w jedną spójną odpowiedź. Użyj do trudnych, wieloetapowych zadań: „zaplanuj kampanię marketingową”, „przeanalizuj X i zaproponuj strategię”, „rozłóż i rozwiąż złożony problem”. Wolniejsze (kilka kroków), ale dokładniejsze.",
      input_schema: obj({ goal: str("Cel/problem do rozłożenia i rozwiązania") }, ["goal"]),
    },
    run: async ({ goal }) => {
      const { runGoal } = await import("./goalPlanner");
      const r = await runGoal(String(goal || ""));
      if (!r.answer) return "Podaj cel/problem do rozłożenia i rozwiązania.";
      const plan = r.steps.length >= 2 ? `\n\n(Rozłożono na ${r.steps.length} kroków${r.skipped.length ? `, ${r.skipped.length} pominięto` : ""}.)` : "";
      return r.answer + plan;
    },
  },
  {
    def: {
      name: "reflect",
      description:
        "Refleksja o użytkowniku (pamięć refleksyjna): jakie WZORCE JARVIS zauważył — powracające tematy, dominujące osoby/projekty, dyscyplina w zadaniach, rytm dnia. Spojrzenie wstecz. Użyj, gdy ktoś pyta „co o mnie zauważyłeś”, „jakie widzisz wzorce”, „podsumuj mnie”, „co o mnie wiesz”.",
      input_schema: obj({}, []),
    },
    run: async () => {
      const { reflectionSummary } = await import("./reflection");
      const { loadEpisodes } = await import("./episodicMemory");
      const d = store.data;
      const people = (d.world?.entities || []);
      const s = reflectionSummary({ episodes: loadEpisodes(), people, tasks: d.tasks }, Date.now());
      return s ? `🪞 Co o Tobie zauważyłem:\n${s}` : "Za mało jeszcze danych, by wyciągać wnioski o wzorcach — porozmawiajmy więcej, a zacznę zauważać.";
    },
  },
  {
    def: {
      name: "set_preference",
      description:
        "Zmień osobiste preferencje JARVIS-a na żądanie: jak ma się do Ciebie zwracać (imię), wyszukiwanie w sieci on/off, adaptacyjny układ menu on/off. Np. „mów do mnie Szefie”, „wyłącz wyszukiwanie w sieci”, „nie układaj menu pod moje nawyki”.",
      input_schema: obj(
        {
          name: str("Jak zwracać się do użytkownika, np. „Marcin”, „Szefie” (opcjonalnie)."),
          web_search: { type: "boolean", description: "Wyszukiwanie w sieci włączone (true) / wyłączone (false) (opcjonalnie)." },
          adaptive_menu: { type: "boolean", description: "Adaptacyjny układ menu wg nawyków on/off (opcjonalnie)." },
        },
        [],
      ),
    },
    run: ({ name, web_search, adaptive_menu }) => {
      const patch: Partial<Settings> = {};
      const changed: string[] = [];
      if (name && String(name).trim()) { patch.userName = String(name).trim().slice(0, 40); changed.push(`zwracam się: ${patch.userName}`); }
      if (typeof web_search === "boolean") { patch.webSearch = web_search; changed.push(web_search ? "wyszukiwanie w sieci: włączone" : "wyszukiwanie w sieci: wyłączone"); }
      if (typeof adaptive_menu === "boolean") { patch.adaptiveUi = adaptive_menu; changed.push(adaptive_menu ? "adaptacyjne menu: włączone" : "adaptacyjne menu: wyłączone"); }
      if (!changed.length) return "Podaj, co zmienić: imię (jak się zwracać), web_search true/false albo adaptive_menu true/false.";
      store.setSettings(patch);
      return `✅ Preferencje zaktualizowane — ${changed.join(", ")}.`;
    },
  },
  {
    def: {
      name: "backup_data",
      description:
        "Zrób kopię zapasową danych użytkownika (zadania, leady, notatki, kalendarz, skrzynka wysłanych, historia postów…) — pobiera plik JSON na urządzenie. Bez kluczy API, bezpieczny do przechowania. Np. „zrób kopię zapasową”, „wyeksportuj moje dane”.",
      input_schema: obj({}, []),
    },
    run: async () => {
      const { exportData } = await import("./backup");
      exportData();
      return "✅ Kopia zapasowa pobrana — plik JSON z Twoimi danymi (bez kluczy API). Schowaj go w bezpiecznym miejscu; wczytasz go w ⚙ → Dane.";
    },
  },
  {
    def: {
      name: "send_test_email",
      description:
        "Wyślij testowy e-mail, żeby sprawdzić, czy wysyłka z aplikacji działa. Domyślnie na Twój własny adres; możesz podać inny w „to”. Wymaga skonfigurowanej poczty (⚙ → Poczta).",
      input_schema: obj({ to: str("Adres odbiorcy testu (opcjonalnie; domyślnie Twój adres z ⚙ Poczta).") }, []),
    },
    run: async ({ to }) => {
      const { sendTestEmail } = await import("./mailer");
      return (await sendTestEmail(to ? String(to) : undefined)).message;
    },
  },
  {
    def: {
      name: "send_offers_all",
      description:
        "Wyślij ofertę e-mail do WSZYSTKICH leadów, którzy mają adres e-mail i nie byli jeszcze mailowani (resztę pomija). Dla każdego pisze ofertę (jeśli brak) i wysyła. Domyślnie maks. 25 na turę (limity Gmaila). Wymaga skonfigurowanej poczty. Używaj, gdy użytkownik mówi: wyślij do wszystkich, roześlij oferty, mailing do leadów.",
      input_schema: obj({ max: { type: "number", description: "Maks. liczba maili w tej turze (1–50, domyślnie 25)." } }, []),
    },
    run: async ({ max }) => {
      const { canSendDirect, sendAllOffers } = await import("./mailer");
      if (!canSendDirect()) {
        return "Najpierw skonfiguruj pocztę: ⚙ → Poczta (adres Gmail + hasło aplikacji); na telefonie dodatkowo ⚙ → Synchronizacja (backend). Bez tego oferty wyślesz ręcznie z 📈 Pulpitu (przycisk „Napisz i otwórz pocztę”).";
      }
      const cap = Math.min(50, Math.max(1, Number(max) || 25));
      const r = await sendAllOffers(cap);
      if (r.total === 0) return "Pulpit jest pusty — najpierw znajdź leady (np. „znajdź leady fryzjer Poznań”).";
      const parts = [`✅ Wysłano ${r.sent} ${r.sent === 1 ? "ofertę" : "ofert"}.`];
      if (r.alreadyEmailed) parts.push(`↪︎ pominięto ${r.alreadyEmailed} już mailowanych`);
      if (r.noEmail) parts.push(`✉️ pominięto ${r.noEmail} bez adresu e-mail`);
      if (r.failed) parts.push(`⚠ nieudane: ${r.failed}${r.errors.length ? ` (${r.errors.join("; ")})` : ""}`);
      if (r.sent >= cap) parts.push(`osiągnięto limit ${cap}/turę — powtórz, by wysłać kolejne`);
      return parts.join(" · ");
    },
  },
  {
    def: {
      name: "salesos_open",
      description:
        "Otwórz osobną aplikację AI Sales OS w przeglądarce (pełny CRM do pozyskiwania klientów). Używaj, gdy użytkownik chce „otworzyć Sales OS / wejść do CRM-u / przejść do panelu sprzedaży”. Wymaga ustawionego adresu (⚙ → Integracje).",
      input_schema: obj({}, []),
    },
    run: () => (openSalesOs() ? "Otwieram AI Sales OS." : "AI Sales OS nie jest skonfigurowany — podaj adres w ⚙ → Integracje."),
  },
  {
    def: {
      name: "salesos_sync",
      description:
        "Pobierz (read-only) leady z osobnej aplikacji AI Sales OS do Pulpitu Sprzedaży JARVIS-a (dedup po nazwie firmy). Używaj, gdy użytkownik mówi „zsynchronizuj Sales OS / ściągnij leady z CRM-u / zaktualizuj leady z Sales OS”.",
      input_schema: obj({}, []),
    },
    run: async () => (await syncFromSalesOs()).message,
  },
  {
    def: {
      name: "salesos_stats",
      description:
        "Pokaż wgląd/statystyki z AI Sales OS: liczba leadów, otwarte/klienci/odrzuceni i wartość wygranych. Używaj na pytania typu „ile mam leadów w Sales OS / jak idzie sprzedaż w CRM / podsumuj pipeline z Sales OS”.",
      input_schema: obj({}, []),
    },
    run: () => salesOsStatsText(),
  },
  {
    def: {
      name: "salesos_push",
      description:
        "Odeślij leady znalezione w JARVIS-ie do AI Sales OS (źródła prawdy) — tam zostaną zescoringowane i wpadną do lejka. Domyślnie wysyła świeże leady (status „nowy”). Używaj, gdy użytkownik mówi „wyślij leady do Sales OS / dodaj te firmy do CRM-u / przerzuć leady do Sales OS”.",
      input_schema: obj({}, []),
    },
    run: async () => {
      if (!salesOsConfigured()) return "AI Sales OS nie jest skonfigurowany — podaj adres i token w ⚙ → Integracje.";
      return (await pushLeadsToSalesOs()).message;
    },
  },
  {
    def: {
      name: "salesos_email",
      description:
        "Zleć AI Sales OS-owi napisanie i WYSŁANIE maila (pierwszy kontakt) do leada — treść i wysyłka dzieją się w Sales OS (źródło prawdy: scoring, kolejka akceptacji, dostawca poczty). Używaj na: „napisz i wyślij mail do <firma> przez Sales OS / odezwij się do <firma> mailowo z CRM / wyślij ofertę do <firma>”. Podaj firmę (znajdę jej e-mail w Pulpicie) lub bezpośrednio e-mail. Ustaw draft_only=true, gdy użytkownik chce tylko szkic do akceptacji (bez wysyłki).",
      input_schema: obj(
        {
          company: str("Nazwa firmy/leada z Pulpitu (znajdę kontakt) — opcjonalnie, jeśli podasz e-mail"),
          email: str("Adres e-mail odbiorcy (opcjonalnie, jeśli podasz firmę)"),
          context: str("Kontekst dla AI: co oferujemy / czego im brakuje (opcjonalnie)"),
          draft_only: { type: "boolean", description: "Tylko szkic do kolejki akceptacji, bez wysyłki (opcjonalnie)" },
        },
        [],
      ),
    },
    run: async ({ company, email, context, draft_only }) => {
      if (!salesOsConfigured()) return "AI Sales OS nie jest skonfigurowany — podaj adres i token w ⚙ → Integracje.";
      const send = draft_only !== true;
      if (company?.trim()) {
        const c = String(company).trim().toLowerCase();
        const lead = (store.data.leads || []).find((l) => l.company.toLowerCase() === c)
          || (store.data.leads || []).find((l) => l.company.toLowerCase().includes(c));
        if (lead) {
          const input = leadToOutreachInput(lead, context);
          input.send = send;
          if (email?.trim()) input.email = String(email).trim();
          return (await outreachViaSalesOs(input)).message;
        }
        if (!email?.trim()) return `Nie mam „${company}" w Pulpicie. Podaj e-mail albo najpierw znajdź/zsynchronizuj leada.`;
      }
      if (!email?.trim()) return "Podaj firmę (z Pulpitu) lub adres e-mail odbiorcy.";
      return (await outreachViaSalesOs({ email: String(email).trim(), companyName: company?.trim(), context: context?.trim(), send })).message;
    },
  },
  {
    def: {
      name: "salesos_flush_emails",
      description:
        "Auto-wyślij zaległe szkice maili z kolejki akceptacji AI Sales OS (do dziennego limitu firmy). Używaj na: „wyślij wszystkie zaległe maile z CRM / opróżnij kolejkę Sales OS / roześlij przygotowane wiadomości”.",
      input_schema: obj({ max: { type: "number", description: "Maks. liczba maili do wysłania (opcjonalnie)" } }, []),
    },
    run: async ({ max }) => {
      if (!salesOsConfigured()) return "AI Sales OS nie jest skonfigurowany — podaj adres i token w ⚙ → Integracje.";
      return (await flushSalesOsOutreach(typeof max === "number" ? max : undefined)).message;
    },
  },
  {
    def: {
      name: "salesos_set_status",
      description:
        "Zmień status leada i wypchnij tę zmianę do lejka AI Sales OS (dwukierunkowo). Używaj na: „oznacz <firma> jako klienta / przesuń <firma> na ofertę / <firma> odrzucił / <firma> już po kontakcie”. Statusy: new (nowy), contacted (kontakt), offer (oferta), won (klient), lost (odrzucony).",
      input_schema: obj(
        {
          company: str("Nazwa firmy/leada z Pulpitu"),
          status: { type: "string", enum: ["new", "contacted", "offer", "won", "lost"], description: "Nowy status leada" },
        },
        ["company", "status"],
      ),
    },
    run: async ({ company, status }) => {
      const c = String(company || "").trim().toLowerCase();
      if (!c) return "Podaj firmę, której status mam zmienić.";
      const lead = (store.data.leads || []).find((l) => l.company.toLowerCase() === c)
        || (store.data.leads || []).find((l) => l.company.toLowerCase().includes(c));
      if (!lead) return `Nie mam „${company}" w Pulpicie. Najpierw znajdź/zsynchronizuj leada.`;
      const st = status as LeadStatus;
      store.setData((d) => { const l = d.leads.find((x) => x.id === lead.id); if (l) { l.status = st; l.updatedAt = Date.now(); } });
      if (!salesOsConfigured() || lead.origin !== "salesos") {
        return `✅ Status „${lead.company}" → ${st} (lokalnie).`;
      }
      const r = await pushLeadStatusToSalesOs({ ...lead, status: st }, st);
      return r ? r.message : `✅ Status „${lead.company}" → ${st}.`;
    },
  },
  // === Pełne sterowanie telefonem (Android "Phone Use" Agent + Check-then-Act + RiskGuard) ===
  {
    def: {
      name: "android_ui_tree",
      description: "Odczytaj skompresowane, ponumerowane drzewo aktywnego ekranu Androida (`[id] Role \"Label\" (x,y)`) i sygnaturę ekranu do pętli Check-then-Act. Pola haseł są twardo blokowane.",
      input_schema: obj({}),
    },
    run: () => saGetUiTree(),
  },
  {
    def: {
      name: "android_tap_id",
      description: "Kliknij element ekranu Androida po numerze [id] z `android_ui_tree` (Check-then-Act + RiskGuard). Podaj expectedSignature i expectedLabel dla weryfikacji, że ekran się nie zmienił.",
      input_schema: obj(
        {
          id: num("Numer elementu [id] z android_ui_tree"),
          expectedSignature: str("Sygnatura ekranu z android_ui_tree (opcjonalnie)"),
          expectedLabel: str("Oczekiwana etykieta elementu (opcjonalnie)"),
        },
        ["id"],
      ),
    },
    run: ({ id, expectedSignature, expectedLabel }) =>
      saTapById(
        Number(id),
        expectedSignature ? String(expectedSignature) : undefined,
        expectedLabel ? String(expectedLabel) : undefined,
      ),
  },
  {
    def: {
      name: "android_type",
      description: "Wpisz tekst w aktywne lub wskazane [id] pole na ekranie telefonu (Android) i opcjonalnie zatwierdź Enter/Szukaj (submit=true). RiskGuard całkowicie blokuje pola haseł.",
      input_schema: obj(
        {
          text: str("Tekst do wpisania"),
          id: num("Opcjonalny numer pola [id] z android_ui_tree"),
          expectedSignature: str("Opcjonalna sygnatura ekranu (Check-then-Act)"),
          submit: { type: "boolean", description: "Czy od razu wysłać/zatwierdzić (Enter / Szukaj) po wpisaniu" },
        },
        ["text"],
      ),
    },
    run: ({ text, id, expectedSignature, submit }) =>
      saType(
        String(text ?? ""),
        id !== undefined ? Number(id) : undefined,
        expectedSignature ? String(expectedSignature) : undefined,
        Boolean(submit),
      ),
  },
  {
    def: {
      name: "android_scroll",
      description: "Przewiń ekran telefonu Android w kierunku: down, up, left lub right (Check-then-Act).",
      input_schema: obj(
        {
          direction: str("Kierunek: down | up | left | right"),
          id: num("Opcjonalny numer przewijalnego kontenera [id]"),
          expectedSignature: str("Opcjonalna sygnatura ekranu (Check-then-Act)"),
        },
        ["direction"],
      ),
    },
    run: ({ direction, id, expectedSignature }) =>
      saScroll(
        String(direction ?? "down"),
        id !== undefined ? Number(id) : undefined,
        expectedSignature ? String(expectedSignature) : undefined,
      ),
  },
  {
    def: {
      name: "android_back",
      description: "Naciśnij systemowy przycisk Wstecz na Androidzie.",
      input_schema: obj({}),
    },
    run: () => saBack(),
  },
  {
    def: {
      name: "android_tap",
      description: "Dotknij ekranu telefonu w punkcie (współrzędne w pikselach od lewego-górnego rogu).",
      input_schema: obj({ x: num("Współrzędna X (px)"), y: num("Współrzędna Y (px)") }, ["x", "y"]),
    },
    run: ({ x, y }) => saTap(Number(x), Number(y)),
  },
  {
    def: {
      name: "android_global",
      description: "Akcja globalna telefonu: back (wstecz), home (ekran główny), recents (ostatnie), notifications (powiadomienia).",
      input_schema: obj({ action: str("back | home | recents | notifications") }, ["action"]),
    },
    run: ({ action }) => saGlobal(String(action ?? "")),
  },
  {
    def: {
      name: "android_open_app",
      description: "Otwórz aplikację na telefonie po nazwie (np. WhatsApp, Gmail, Ustawienia, Chrome). Aplikacje bankowe/bezpieczeństwa wymagają potwierdzenia RiskGuard.",
      input_schema: obj({ name: str("Nazwa aplikacji") }, ["name"]),
    },
    run: ({ name }) => saOpenApp(String(name ?? "")),
  },
  {
    def: {
      name: "android_open_settings",
      description: "Otwórz Ustawienia systemu Androida; opcjonalnie sekcja: wifi, bluetooth, sound, display, location, battery, apps.",
      input_schema: obj({ section: str("Sekcja ustawień (opcjonalnie)") }),
    },
    run: ({ section }) => saOpenSettings(section ? String(section) : undefined),
  },
  {
    def: {
      name: "android_read_sms",
      description: "Odczytaj ostatnie wiadomości SMS na telefonie Android (wymaga jednorazowego uprawnienia READ_SMS). Możesz filtrować po numerze/nadawcy/treści (`query`) lub skrzynce (`inbox` / `sent` / `all`).",
      input_schema: obj({
        limit: num("Liczba wiadomości do odczytu (1–30, domyślnie 10)"),
        query: str("Opcjonalna fraza lub numer/nadawca do filtrowania"),
        box: str("Skrzynka: all | inbox | sent (domyślnie all)"),
      }),
    },
    run: ({ limit, query, box }) =>
      saReadSms({
        limit: limit !== undefined ? Number(limit) : 10,
        query: query ? String(query) : undefined,
        box: box === "inbox" || box === "sent" ? box : "all",
      }),
  },
  {
    def: {
      name: "android_volume",
      description: "Steruj głośnością i trybem dźwięku na telefonie Android (np. „zrób ciszej”, „podgłośnij”, „ustaw głośność na 30%”, „wycisz / tryb cichy”, „wibracje”, „włącz dźwięk”).",
      input_schema: obj(
        {
          action: str("Akcja: get | up | down | set | mute | unmute | silent | vibrate | normal"),
          stream: str("Strumień: media | ring | alarm | notification | call (domyślnie media)"),
          percent: num("Poziom głośności 0–100 (gdy action=set)"),
        },
        ["action"],
      ),
    },
    run: ({ action, stream, percent }) => {
      const a = String(action ?? "get").toLowerCase();
      const allowed = new Set(["get", "up", "down", "set", "mute", "unmute", "silent", "vibrate", "normal"]);
      const st = String(stream ?? "media").toLowerCase();
      return saControlVolume({
        action: (allowed.has(a) ? a : "get") as "get" | "up" | "down" | "set" | "mute" | "unmute" | "silent" | "vibrate" | "normal",
        stream: (st === "ring" || st === "alarm" || st === "notification" || st === "call" ? st : "media"),
        percent: percent !== undefined ? Number(percent) : undefined,
      });
    },
  },
  {
    def: {
      name: "android_flashlight",
      description: "Włącz (`on: true`) lub wyłącz (`on: false`) latarkę w telefonie Android.",
      input_schema: obj({ on: { type: "boolean", description: "true = włącz, false = wyłącz" } }, ["on"]),
    },
    run: ({ on }) => saToggleFlashlight(Boolean(on)),
  },
  {
    def: {
      name: "android_search",
      description: "Wyszukaj hasło bezpośrednio na telefonie Android (uruchamia wyszukiwarkę systemową / Google dla podanej frazy).",
      input_schema: obj({ query: str("Fraza do wyszukania na telefonie") }, ["query"]),
    },
    run: ({ query }) => saSearchOnPhone(String(query ?? "")),
  },
  {
    def: {
      name: "android_background_mode",
      description: "Włącz lub wyłącz ciągłe działanie i nasłuch słowa-klucza („Jarvis / Szef”) w tle na Androidzie.",
      input_schema: obj({ enabled: { type: "boolean", description: "true = włącz w tle, false = wyłącz" } }, ["enabled"]),
    },
    run: ({ enabled }) => saSetBackgroundMode(Boolean(enabled)),
  },
  // === Developer Copilot — wiedza o WŁASNYM kodzie (Project Knowledge Engine) ===
  {
    def: {
      name: "project_knowledge",
      description: "Odpowiada na pytania O TYM PROJEKCIE (kodzie aplikacji JARVIS): gdzie coś jest zaimplementowane, który moduł za co odpowiada, ryzyko zmiany, powiązania, testy. Używaj, gdy użytkownik pyta o architekturę/kod JARVIS-a (np. gdzie liczone są pieniądze, który moduł od OCR, pokaż wszystko od voice). NIE używaj do zwykłych pytań — tylko do pytań o budowę aplikacji.",
      input_schema: obj({ query: str("Pytanie o projekt/kod, np. gdzie liczone są pieniądze") }, ["query"]),
    },
    run: async ({ query }) => {
      try {
        const idx = (await import("../generated/knowledge-index.json")).default as unknown as KnowledgeIndex;
        return answerProjectQuestion(idx, String(query ?? ""));
      } catch {
        return "Baza wiedzy o projekcie jest niedostępna w tej wersji. Zregeneruj ją poleceniem: npm run knowledge.";
      }
    },
  },
  // === Jeden Jarvis: czat jako pilot do CAŁEJ aplikacji — otwiera dowolny moduł ===
  {
    def: {
      name: "open_screen",
      description:
        "Otwiera wewnętrzną zakładkę/ekran aplikacji JARVIS (np. Finanse, Studio Obrazów, Kreator stron, Pulpit Sprzedaży, Reklamy, Kontent, Ustawienia, Pamięć, Zadania, Tłumacz, Koszty AI, Tryb Szefa). UWAGA: NIE służy do podglądu pulpitu systemu Ubuntu ani ekranu laptopa (do pulpitu użyj `desktop_screen_inspect`, `desktop_windows_list` lub `desktop_ui_tree`).",
      input_schema: obj({ name: str("Nazwa modułu JARVIS, np. Finanse, Studio, Kreator stron, Ustawienia, Reklamy") }, ["name"]),
    },
    run: async ({ name }) => {
      const s = resolveScreen(String(name ?? ""));
      if (!s) return `Nie rozpoznałem modułu. Dostępne m.in.: ${SCREENS.slice(0, 12).map((x) => x.label).join(", ")}…`;
      const gw = await invokeAction(`nav.open:${s.id}`, { screen: s.id }, { origin: "chat" });
      if (!gw.ok) requestScreen(s.id);
      return `✅ Otwieram: ${s.label}.`;
    },
  },
  // === Finanse z czatu (Jeden Jarvis) — dodaj projekt / zmień status / podsumowanie ===
  {
    def: {
      name: "finance_add_project",
      description: "Dodaj projekt/zlecenie do modułu Finanse (kwota netto, opcjonalnie klient, koszt, status). Używaj, gdy użytkownik mówi np. dodaj projekt na 8000 dla firmy X, nowe zlecenie strona za 5000.",
      input_schema: obj({
        name: str("Nazwa projektu/zlecenia"),
        amount: num("Kwota netto w zł"),
        client: str("Klient (opcjonalnie)"),
        cost: num("Koszt w zł (opcjonalnie)"),
        status: str("Status (opcjonalnie): lead, oferta, negocjacje, w_realizacji, review, gotowe, oczekuje_platnosci, oplacone, zamkniete, anulowane"),
      }, ["name", "amount"]),
    },
    run: ({ name, amount, client, cost, status }) => {
      const nm = String(name ?? "").trim();
      if (!nm) return "Podaj nazwę projektu.";
      const st = (FINANCE_STATUSES.find((s) => s.id === status)?.id || "lead") as FinanceStatus;
      const now = Date.now();
      const clientName = client ? String(client).trim() : "";
      // Ta sama zasada co formularz w Finansach: dokładne dopasowanie nazwy klienta do istniejącego
      // leada łączy projekt po ID (leadId), nie tylko po nazwie firmy — inaczej ta ścieżka (czat/głos)
      // byłaby jedynym miejscem tworzenia projektu bez cyfrowego powiązania z klientem.
      // Auto-łączenie TYLKO przy jednoznacznym dopasowaniu: dwie firmy o tej samej nazwie → NIE
      // zgadujemy, której dotyczy projekt (rekord zostaje bez leadId, nazwa klienta zostaje).
      const nameMatches = clientName ? (store.data.leads || []).filter((l) => l.company.trim().toLowerCase() === clientName.toLowerCase()) : [];
      const matchedLead = nameMatches.length === 1 ? nameMatches[0] : undefined;
      const p: FinanceProject = { id: uid(), name: nm, client: clientName || undefined, leadId: matchedLead?.id, status: st, amount: Number(amount) || 0, cost: cost != null ? Number(cost) || undefined : undefined, createdAt: now, updatedAt: now };
      store.setData((d) => { if (!d.financeProjects) d.financeProjects = []; d.financeProjects.unshift(p); });
      const ambiguous = nameMatches.length > 1 ? ", w CRM jest kilku klientów o tej nazwie — nie zgaduję, którego dotyczy" : "";
      return `✅ Dodano projekt: ${p.name}${p.client ? ` (klient ${p.client}${matchedLead ? ", połączony z leadem" : ambiguous})` : ""} — ${Math.round(p.amount).toLocaleString("pl-PL")} zł, status ${st}.`;
    },
  },
  {
    def: {
      name: "finance_set_status",
      description: "Zmień status projektu finansowego (dopasowanie po fragmencie nazwy). Status oplacone WYMAGA paid_amount (realnie wpłacona kwota) — jeśli użytkownik nie podał kwoty, NIE zgaduj i nie wywołuj z oplacone; dopytaj go najpierw. Kwota niższa niż wartość projektu zostaje częściową wpłatą (oczekuje_platnosci), dokładnie jak w interfejsie.",
      input_schema: obj(
        { name: str("Fragment nazwy projektu"), status: str("Nowy status, np. oplacone, w_realizacji, anulowane"), paid_amount: num("Realnie wpłacona kwota w PLN — WYMAGANE, gdy status=oplacone. Nigdy nie zgaduj tej wartości.") },
        ["name", "status"],
      ),
    },
    run: ({ name, status, paid_amount }) => {
      const st = FINANCE_STATUSES.find((s) => s.id === status || s.label.toLowerCase() === String(status ?? "").toLowerCase());
      if (!st) return `Nieznany status. Dostępne: ${FINANCE_STATUSES.map((s) => s.id).join(", ")}.`;
      // „oplacone" bez realnej kwoty wpłaty byłoby zgadywaniem przychodu — UI zawsze pyta o kwotę
      // (window.prompt + applyPayment); tu wymagamy tego samego dowodu zamiast cicho zakładać 100%.
      const amt = Number(paid_amount);
      if (st.id === "oplacone" && !(Number.isFinite(amt) && amt > 0)) {
        return "Żeby oznaczyć projekt jako opłacony, potrzebuję realnie wpłaconej kwoty (paid_amount) — dopytaj użytkownika, ile wpłynęło, zanim wywołasz to narzędzie ponownie. Nie zakładam automatycznie pełnej kwoty.";
      }
      const q = String(name ?? "").trim().toLowerCase();
      let hit = "";
      let resultLabel = "";
      store.setData((d) => {
        const list = d.financeProjects || [];
        const idx = list.findIndex((x) => x.name.toLowerCase().includes(q));
        if (idx < 0) return;
        hit = list[idx].name;
        if (st.id === "oplacone") {
          const updated = applyPayment(list[idx], { amount: amt }, Date.now());
          list[idx] = updated;
          resultLabel = FINANCE_STATUSES.find((s) => s.id === updated.status)?.label || updated.status;
        } else {
          list[idx].status = st.id;
          list[idx].updatedAt = Date.now();
          resultLabel = st.label;
        }
      });
      return hit ? `✅ Projekt ${hit} → status ${resultLabel}.` : `Nie znalazłem projektu pasującego do "${name}".`;
    },
  },
  {
    def: {
      name: "finance_summary",
      description: "Podsumowanie finansów: przychód, zysk, marża, ROI, zapłacone/do zapłaty, liczba projektów i klientów, najlepszy klient. Używaj, gdy użytkownik pyta np. ile zarobiłem, jak stoją finanse, pokaż zysk.",
      input_schema: obj({}),
    },
    run: () => financeSummaryText(store.data.financeProjects || []),
  },
  // === Kręgosłup procesu (lead → kasa): status i następny krok ===
  {
    def: {
      name: "business_status",
      description: "Pokaż etap procesu sprzedaży dla firmy (lead → teczka → oferta → mail → projekt finansowy → opłacone). Podaj fragment nazwy firmy. Używaj, gdy pytasz: na jakim etapie jest [firma], co dalej z [klient].",
      input_schema: obj({ company: str("Fragment nazwy firmy/leada") }, ["company"]),
    },
    run: async ({ company }) => {
      const q = String(company ?? "").toLowerCase().trim();
      const lead = (store.data.leads || []).find((l) => l.company.toLowerCase().includes(q));
      if (!lead) return `Nie mam leada pasującego do "${company}". Użyj find_leads albo save_lead.`;
      const { businessStatusText } = await import("./businessFlow");
      return businessStatusText(lead, store.data.financeProjects || [], store.data.sentMail || []);
    },
  },
  {
    def: {
      name: "business_next_step",
      description: "Wskaż JEDEN konkretny następny krok w procesie sprzedaży dla firmy i dokąd przejść. Podaj fragment nazwy firmy. Używaj, gdy pytasz: co teraz zrobić z [klient], jaki następny ruch.",
      input_schema: obj({ company: str("Fragment nazwy firmy/leada") }, ["company"]),
    },
    run: async ({ company }) => {
      const q = String(company ?? "").toLowerCase().trim();
      const lead = (store.data.leads || []).find((l) => l.company.toLowerCase().includes(q));
      if (!lead) return `Nie mam leada pasującego do "${company}".`;
      const { computeJourney } = await import("./businessFlow");
      const j = computeJourney(lead, store.data.financeProjects || [], store.data.sentMail || []);
      return `➡ ${lead.company}: ${j.label} — ${j.reason} (otwórz: ${j.screen})`;
    },
  },
  // === Symulator decyzji (businessSimulator) — „co jeśli", NIGDY jako pewny fakt ===
  // Czyste funkcje z businessSimulator.ts — istniały wcześniej wyłącznie w testach, bez konsumenta
  // produkcyjnego. Tu tylko WPIĘCIE (żadnej nowej logiki): baseline/średnia wartość zlecenia liczone
  // z REALNYCH danych store (nie zmyślamy), a wynik zawsze niesie założenia i widełki niepewności.
  {
    def: {
      name: "simulate_price_change",
      description: "Symulacja „co jeśli zmienię cenę o X%” — licząc z Twojego REALNEGO przychodu jako punktu startowego. To PROGNOZA z założeniami i widełkami niepewności, NIGDY pewny fakt. Używaj, gdy pytasz: co jeśli podniosę/obniżę ceny.",
      input_schema: obj(
        { delta_pct: num("Zmiana ceny w % (np. 10 = podwyżka o 10%, -15 = obniżka o 15%)"), demand_elasticity: num("Elastyczność popytu 0..3 (opcjonalnie; domyślnie 0.5 — umiarkowana reakcja klientów)") },
        ["delta_pct"],
      ),
    },
    run: async ({ delta_pct, demand_elasticity }) => {
      const { simulatePriceChange } = await import("./businessSimulator");
      const baseline = financeKpis(store.data.financeProjects || []).revenue;
      const r = simulatePriceChange({ baselineRevenue: baseline, deltaPct: Number(delta_pct) || 0, demandElasticity: demand_elasticity != null ? Number(demand_elasticity) : undefined });
      return `🔮 SYMULACJA (nie fakt): ${r.explanation} Założenia: ${r.assumptions.join("; ")}. ${r.uncertainty}`;
    },
  },
  {
    def: {
      name: "simulate_send_offers",
      description: "Symulacja „co jeśli wyślę N ofert” — oczekiwany przychód z Twojej realnej średniej wartości zlecenia (chyba że podasz inną). To PROGNOZA z założeniami i widełkami, NIGDY pewny fakt. Używaj, gdy pytasz: co jeśli zadzwonię/wyślę do X leadów.",
      input_schema: obj(
        { offers: num("Ile ofert/rozmów planujesz"), conversion_rate: num("Współczynnik konwersji 0..1 (opcjonalnie; domyślnie 0.05 = 5%)"), avg_deal_value: num("Średnia wartość zlecenia w zł (opcjonalnie; domyślnie z Twoich realnych finansów)") },
        ["offers"],
      ),
    },
    run: async ({ offers, conversion_rate, avg_deal_value }) => {
      const { simulateSendOffers } = await import("./businessSimulator");
      const avgFromReal = financeKpis(store.data.financeProjects || []).avgValue;
      const r = simulateSendOffers({ offers: Number(offers) || 0, conversionRate: conversion_rate != null ? Number(conversion_rate) : undefined, avgDealValue: avg_deal_value != null ? Number(avg_deal_value) : avgFromReal });
      return `🔮 SYMULACJA (nie fakt): ${r.explanation} Założenia: ${r.assumptions.join("; ")}. ${r.uncertainty}`;
    },
  },
  {
    def: {
      name: "rank_clients_by_efficiency",
      description: "Ranking klientów wg REALNEGO zysku na godzinę pracy (nie samego przychodu) — pokazuje, kto naprawdę się opłaca. Liczone z Twoich projektów finansowych. Używaj, gdy pytasz: który klient jest najbardziej opłacalny, na kim najwięcej zarabiam na godzinę.",
      input_schema: obj({}),
    },
    run: async () => {
      const { bestClientByProfitToTime } = await import("./businessSimulator");
      const ranking = bestClientByProfitToTime(store.data.financeProjects || []);
      if (!ranking.length) return "Brak danych — dodaj projekty z godzinami pracy (Finanse), żeby policzyć zysk na godzinę.";
      // Klienci bez zapisanych godzin NIE konkurują liczbowo w rankingu zł/h (zysk całkowity to inna
      // jednostka) — osobna sekcja z jasnym komunikatem, nigdy „najbardziej efektywny".
      const withRate = ranking.filter((c) => c.profitPerHour != null);
      const noHours = ranking.filter((c) => c.profitPerHour == null);
      const parts: string[] = [];
      if (withRate.length) {
        const lines = withRate.slice(0, 5).map((c, i) => `${i + 1}. ${c.client}: ${(c.profitPerHour as number).toLocaleString("pl-PL")} zł/h (${c.profit.toLocaleString("pl-PL")} zł zysku przy ${c.hours}h)`);
        parts.push(`📊 Ranking klientów wg zysku na godzinę:\n${lines.join("\n")}`);
      } else {
        parts.push("📊 Żaden klient nie ma zapisanych godzin — nie da się policzyć zysku na godzinę (uzupełnij godziny w Finansach).");
      }
      if (noHours.length) {
        const lines = noHours.slice(0, 5).map((c) => `• ${c.client}: ${c.profit.toLocaleString("pl-PL")} zł zysku (brak danych o godzinach — nie da się porównać stawki)`);
        parts.push(`Poza rankingiem (brak godzin):\n${lines.join("\n")}`);
      }
      return parts.join("\n\n");
    },
  },
  {
    def: {
      name: "mission_demo",
      description: "Pokaz Sztafety Misji (Project Horizon): jeden cel wykonywany na dwóch węzłach — telefon + urządzenie-EMULATOR mówiące protokołem MCP (jawna SYMULACJA sprzętu, nie fizyczny ESP32). Pokazuje na żywo: usterkę urządzenia w połowie misji → uczciwą pauzę bez cichych ponowień → wznowienie BEZ powtórzenia wykonanych kroków → łańcuch dowodów, gdzie każde „zrobione” pochodzi z ODCZYTU ZWROTNEGO stanu urządzenia. Używaj, gdy użytkownik mówi: pokaż sztafetę misji, zademonstruj misję, pokaż jak działa sztafeta.",
      input_schema: obj({}, []),
    },
    run: async () => {
      const { runDemoMission } = await import("./horizon/demoMission");
      return runDemoMission("demo-" + uid(), Date.now());
    },
  },
  {
    def: {
      name: "mission_status",
      description: "Status misji Sztafety (Project Horizon): które misje są domknięte / wstrzymane / czekają na Twoje zatwierdzenie, z łańcuchem dowodów (każde potwierdzenie = odczyt zwrotny z węzła, nie deklaracja). Używaj, gdy użytkownik pyta: status misji, co z misją, pokaż dowody misji.",
      input_schema: obj({}, []),
    },
    run: async () => {
      const { missionStatusReport } = await import("./horizon/demoMission");
      return missionStatusReport();
    },
  },
  {
    def: {
      name: "mission_why",
      description: "Czarna skrzynka misji Sztafety (Project Horizon): wyjaśnia PO LUDZKU, dlaczego ostatnia misja jest w danym stanie — co potwierdzone, co ją blokuje, dlaczego stoi (twarda granica / brak dowodu / usterka) i ostatnie fakty z łańcucha dowodów. Odpowiada wyłącznie z faktów, nigdy z domysłu. Używaj, gdy użytkownik pyta: dlaczego, dlaczego misja stoi, wyjaśnij misję, co się stało z misją.",
      input_schema: obj({}, []),
    },
    run: async () => {
      const { missionWhyReport } = await import("./horizon/demoMission");
      return missionWhyReport(false);
    },
  },
  {
    def: {
      name: "mission_undo",
      description: "Cofnij ostatni krok misji Sztafety w świecie fizycznym (Project Horizon): przywraca stan urządzenia sprzed kroku OPERACJĄ ODWROTNĄ i potwierdza odczytem zwrotnym — nigdy nie kasuje dowodu, dopisuje fakt cofnięcia. Cofa TYLKO odwracalne kroki urządzenia; twarde granice (płatność, publikacja) są nieodwracalne i mówi to wprost. Używaj, gdy użytkownik mówi: cofnij, cofnij to, wróć do poprzedniego stanu, odwołaj ostatni krok misji.",
      input_schema: obj({}, []),
    },
    run: async () => {
      const { missionUndoLast } = await import("./horizon/demoMission");
      return missionUndoLast(Date.now());
    },
  },
  {
    def: {
      name: "prediction_ledger_status",
      description: "Ile razy JARVIS miał rację? Uczciwe podsumowanie celności własnych przewidywań o zaniedbanych relacjach (Dziennik Predykcji) — nie zmyślony procent, tylko realne liczby: ile ostrzeżeń się sprawdziło, ile razy zdążyłeś zareagować, ile czeka na termin. Używaj, gdy pytasz: ile razy miałeś rację, jak trafne są Twoje przewidywania, sprawdź swoją celność.",
      input_schema: obj({ company: str("Nazwa firmy (opcjonalnie) — podsumowanie tylko dla tego klienta") }, []),
    },
    run: ({ company }) => {
      const ledger = store.data.predictionLedger || [];
      const learningEnabled = store.settings.predictionLearning !== false;
      const name = company ? String(company).trim().toLowerCase() : "";
      if (!name) {
        const pendingCount = ledger.filter((r) => !r.evidence).length;
        const extra = pendingCount > 0 ? ` Aktywnych prognoz: ${pendingCount} — pełna lista z przesłankami w 🧠 Umyśle JARVISA.` : "";
        return `🔮 ${calibrationText(calibrationSummary(ledger))}${extra}`;
      }
      // Duplikaty klientów (ta sama nazwa firmy, różne rekordy CRM) — NIE zgaduj, który to.
      // Milczące wybranie pierwszego pokazałoby celność złego klienta bez ostrzeżenia.
      const matches = (store.data.leads || []).filter((l) => l.company.trim().toLowerCase() === name);
      if (!matches.length) return `Nie znalazłem klienta „${company}” w CRM.`;
      if (matches.length > 1) return `W CRM jest ${matches.length} klientów o nazwie „${company}” — otwórz konkretną teczkę klienta, żeby zobaczyć jego celność (tu nie da się jednoznacznie wybrać).`;
      const entityId = matches[0].id;
      const summary = calibrationSummary(ledger, entityId);
      const active = ledger.find((r) => r.entityId === entityId && !r.evidence);
      const parts = [
        `🔮 ${calibrationText(summary)}`,
        ...(active ? [`Aktywna prognoza (pewność ${Math.round(active.confidence * 100)}%, sprawdzę ${new Date(active.checkAt).toLocaleDateString("pl-PL")}): ${active.claim}`] : []),
        explainLearning(ledger, entityId, { learningEnabled }),
      ];
      return parts.join("\n");
    },
  },
  {
    def: {
      name: "expert_council",
      description: "Rada Ekspertów (Multi-Agent Sparring): uruchamia równolegle 3 perspektywy (Inżynier-Praktyk, Strateg-Finansista, Sceptyczny Krytyk) i syntetyzuje jeden zwięzły werdykt (<= 30 s). Używaj przy haśle „Narada:” albo przy ważnych decyzjach biznesowych/technicznych.",
      input_schema: obj({ topic: str("Temat lub decyzja do przeanalizowania przez Radę Ekspertów") }, ["topic"]),
    },
    run: async ({ topic }) => {
      const { runExpertCouncil } = await import("./expertCouncil");
      const res = await runExpertCouncil(String(topic || ""));
      return [
        `🏛 Werdykt Rady Ekspertów: ${res.verdict}`,
        "",
        ...res.opinions.map((o) => `${o.label}: ${o.text}`),
      ].join("\n");
    },
  },
  {
    def: {
      name: "live_vision",
      description: "Oczy w terenie („Pokaż Jarvisowi” / „popatrz na to”): robi skompresowane zdjęcie tylną kamerą i zwraca krótką instrukcję głosową (2–3 zdania) bez konieczności patrzenia w ekran.",
      input_schema: obj({ question: str("Pytanie do obrazu z tylnej kamery (opcjonalnie)") }, []),
    },
    run: async ({ question }) => {
      const { runLiveVision } = await import("./liveVision");
      const res = await runLiveVision(question ? String(question) : undefined);
      if (!res) return "Anulowano zrobienie zdjęcia z tylnej kamery.";
      return res.spokenText;
    },
  },
  {
    def: {
      name: "get_jarvis_status",
      description: "Samowiedza JARVIS-a: zwraca aktualną mapę własną (wersja, platforma, aktywny dostawca AI/model, silnik TTS i tempo, tryb osobowości, profil autonomii STANDARD/OPERATOR, Budżet Ciszy, status połączeń Modal/proxy/kamera oraz liczba narzędzi). Używaj, gdy użytkownik pyta kim jesteś, jak działasz, jaki masz model/głos lub co potrafisz.",
      input_schema: obj({}, []),
    },
    run: async () => {
      const { buildSelfManifest } = await import("./selfManifest");
      const m = buildSelfManifest(toolDefs.map((d) => d.name));
      return JSON.stringify(m, null, 2);
    },
  },
  {
    def: {
      name: "update_jarvis_settings",
      description: "Autonomiczna zmiana ustawień własnych JARVIS-a z walidacją schematu i zapisem stanu do cofnięcia (undo). Obsługuje: provider (auto/modal/gemini/xai/openrouter/groq/anthropic/ollama…), model, voiceMode, voiceRate (0.5-2.0), voicePitch (0.5-2.0), colabTtsVoice (Marek/Zofia), speak, personalityMode, voiceModeProtocol, autonomyProfile (STANDARD/OPERATOR/FULL/UNRESTRICTED), wakeWord (praca w tle), unfilteredLocal, freeMode, deepThink, webSearch, liveVoiceMode, liveVoicePersona, liveVoicePacing, liveVoiceEngine, liveVoiceBargeIn, intelligenceMode, responseLength, theme, userName, modalUrl, modalVoiceUrl, proxyUrl, proactiveDailyLimit, quietStartHour, quietEndHour.",
      input_schema: obj(
        {
          provider: str("Dostawca AI: auto, modal, gemini, xai (Grok), anthropic, groq, openrouter, ollama itp."),
          model: str("Nazwa modelu AI"),
          voiceMode: str("Silnik TTS: system, gemini, eleven, openai, modal, fish, local"),
          voiceRate: num("Tempo mowy (0.5 do 2.0)"),
          voicePitch: num("Wysokość głosu (0.5 do 2.0)"),
          colabTtsVoice: str("Polski głos neuronowy: pl-PL-MarekNeural lub pl-PL-ZofiaNeural"),
          speak: { type: "boolean", description: "Czy czytać odpowiedzi na głos" },
          elevenLabsModel: str("eleven_flash_v2_5 lub eleven_multilingual_v2"),
          openaiTtsModel: str("gpt-4o-mini-tts, tts-1 lub tts-1-hd"),
          openaiTtsVoice: str("Głos OpenAI TTS np. onyx, ash, coral, alloy"),
          geminiVoice: str("Głos Gemini np. Charon, Orus, Puck, Aoede"),
          personalityMode: str("AUTO, BOJOWY, KUMPEL, ANIOL_STROZ lub ADWOKAT_DIABLA"),
          voiceModeProtocol: { type: "boolean", description: "Protokół Mówionej Polszczyzny (krótkie 2-3 zdania pod TTS)" },
          autonomyProfile: str("STANDARD, OPERATOR, FULL lub UNRESTRICTED"),
          wakeWord: { type: "boolean", description: "Włącz/wyłącz działanie i nasłuch w tle na Androidzie" },
          unfilteredLocal: { type: "boolean", description: "Tryb 18+ bez filtra/moralizowania" },
          freeMode: { type: "boolean", description: "Tryb oszczędny / wyłącznie darmowe modele" },
          deepThink: { type: "boolean", description: "Głębokie myślenie dla trudnych pytań" },
          webSearch: { type: "boolean", description: "Wyszukiwanie aktualnych informacji w sieci" },
          liveVoiceMode: str("Tryb Live Voice: auto | fast | smart | deep"),
          liveVoicePersona: str("Styl Live Voice: natural | polymath | mentor | engineer"),
          liveVoicePacing: str("Tempo pauz Live Voice: fast | balanced | patient"),
          liveVoiceEngine: str("Silnik rozmowy na żywo: auto | gemini | loop | jarvis-live"),
          liveVoiceBargeIn: { type: "boolean", description: "Przerywanie głosem (Hands-Free Barge-In)" },
          colabAutoStart: { type: "boolean", description: "Auto-uruchamianie Google Colab GPU" },
          colabPreferredGpu: str("GPU Colab: AUTO | L4 | A100 | T4 | H100"),
          colabPreferredModel: str("Preferowany model Google Colab"),
          intelligenceMode: str("Poziom inteligencji: economy | balanced | maximum"),
          responseLength: str("Długość odpowiedzi: concise | balanced | detailed"),
          theme: str("Motyw interfejsu: default, cyan, emerald, amber, violet, crimson, editorial, light"),
          userName: str("Imię/zwrot do użytkownika"),
          modalUrl: str("Pełny adres http(s):// endpointu Modal Brain"),
          modalVoiceUrl: str("Pełny adres http(s):// endpointu Modal Voice"),
          proxyUrl: str("Pełny adres http(s):// proxy"),
          proactiveDailyLimit: num("Dzienny limit Budżetu Ciszy (0-20)"),
          quietStartHour: num("Godzina startu ciszy nocnej (0-23)"),
          quietEndHour: num("Godzina końca ciszy nocnej (0-23)"),
        },
        [],
      ),
    },
    run: async (args) => {
      const { validateAndApplyJarvisSettings } = await import("./selfManifest");
      const rec = args as Record<string, unknown>;
      const res = validateAndApplyJarvisSettings(rec, "tool:update_jarvis_settings");
      if (res.ok && typeof rec.wakeWord === "boolean" && systemActionsAvailable()) {
        await saSetBackgroundMode(rec.wakeWord);
      }
      return res.summary;
    },
  },
  {
    def: {
      name: "rollback_jarvis_settings",
      description: "Cofnij (1-klikowe undo) ostatnią autonomiczną zmianę ustawień JARVIS-a wprowadzoną przez update_jarvis_settings.",
      input_schema: obj({}, []),
    },
    run: async () => {
      const { rollbackJarvisSettings } = await import("./selfManifest");
      return rollbackJarvisSettings().summary;
    },
  },
  {
    def: {
      name: "sync_google_keys",
      description:
        "Pobierz i zapisz klucze API (Gemini ×N, Modal, Colab) z połączonego konta Google użytkownika — bez wklejania kluczy. Użyj, gdy użytkownik prosi o naprawę/odświeżenie kluczy, gdy Gemini/Live nie działa lub pyta o klucze. Zwraca tylko podsumowanie (nigdy wartości kluczy).",
      input_schema: obj({}, []),
    },
    run: async () => {
      const { syncKeysFromGoogleAccount } = await import("./colabAutoLauncher");
      const r = await syncKeysFromGoogleAccount({ silent: true, force: true });
      return r.ok
        ? `Klucze odświeżone z konta Google: ${r.message || "gotowe"}.`
        : `Nie udało się odświeżyć kluczy: ${r.message || "połącz konto Google w panelu Colab"}.`;
    },
  },
  // --- JARVIS PHASE 4: AUTOPILOT ORCHESTRATOR (Core <-> Forge Engine / Adaptive Intelligence) ---
  {
    def: {
      name: "autopilot_run",
      description:
        "Uruchom autonomicznego JARVIS Autopilota dla zadania programistycznego/inżynierskiego (naprawa błędu, funkcja wieloplikowa, nowy moduł). Zero ręcznej konfiguracji: sam dobiera poziom inteligencji, darmowy model (0 USD), zespół agentów, uruchamia testy i recenzję; dla operacji ryzykownych zatrzymuje się i prosi o decyzję użytkownika.",
      input_schema: obj(
        {
          goal: str("Konkretny cel zadania do wykonania w repozytorium"),
          repoPath: str("Opcjonalna ścieżka do repozytorium (domyślnie aktywne repozytorium serwera Forge)"),
          backgroundWorktree: { type: "boolean", description: "Gdy true, wysyła zadanie do demona w tle w izolowanym Git worktree z Auto-Routerem złożoności" },
        },
        ["goal"],
      ),
    },
    run: async (args) => {
      const a = args as { goal?: string; repoPath?: string; backgroundWorktree?: boolean };
      const goal = String(a.goal || "").trim();
      if (!goal) return "Podaj cel zadania (parametr goal).";
      if (a.backgroundWorktree) {
        const { enqueueForgeDaemonJob, routeForgeTaskModel } = await import("./forgeClient");
        const routed = await routeForgeTaskModel({ goal, repoPath: a.repoPath ? String(a.repoPath) : undefined });
        const enq = await enqueueForgeDaemonJob({
          goal,
          engine: "auto",
          repoPath: a.repoPath ? String(a.repoPath) : undefined,
        });
        if (!enq.ok || !enq.job) {
          return `Nie udało się dodać zadania do kolejki tła Forge: ${enq.error || "sprawdź czy serwer Forge :3220 działa"}.`;
        }
        return [
          `🔄 Zlecono w Jarvis Forge w tle (${enq.job.id}) w izolowanym Git worktree.`,
          `Auto-Router dobrał: ${enq.routed?.shortLabel || routed.recommended.shortLabel} (${routed.difficulty.labelPl}, ${routed.intent.labelPl}).`,
          `Powód: ${routed.recommended.reasonPl}`,
        ].join("\n");
      }
      const { startAutopilotRun } = await import("./forgeClient");
      const res = await startAutopilotRun({
        goal,
        repoPath: a.repoPath ? String(a.repoPath) : undefined,
        costPolicy: "zero_cost",
        initiatedBy: "agent",
      });
      const r = res.run;
      const tier = r?.activeIntelligenceTier || r?.teamComposition?.initialTier || "auto";
      const team = r?.teamComposition?.teamPattern || "auto";
      if (res.status === "waiting_approval" && r?.pendingDecision) {
        return [
          `⏸ AUTOPILOT (${res.runId || "?"}) — WYMAGANA DECYZJA UŻYTKOWNIKA (${r.pendingDecision.title}).`,
          `Powód: ${r.pendingDecision.reason}`,
          `Zatwierdź lub odrzuć w panelu Jarvis Forge albo narzędziem autopilot_decide.`,
        ].join("\n");
      }
      if (res.status === "blocked") {
        return [
          `⛔ AUTOPILOT (${res.runId || "?"}) — ZABLOKOWANY (0 USD, bez cichego przełączenia na płatny model).`,
          r?.finalResult || r?.pendingDecision?.reason || "Brak dostępnego darmowego wykonawcy.",
        ].join("\n");
      }
      return [
        `🚀 AUTOPILOT uruchomiony (${res.runId || "?"}) · status: ${res.status}`,
        `Trudność: ${r?.difficulty?.level || "auto"} · poziom: ${tier} · zespół: ${team}`,
        `Sprawdź postęp przez autopilot_status lub otwórz ekran Jarvis Forge.`,
      ].join("\n");
    },
  },
  {
    def: {
      name: "autopilot_status",
      description: "Sprawdź aktualny status, postęp, aktywny model, zmienione pliki, wyniki testów i ewentualne oczekujące decyzje zadań JARVIS Autopilota.",
      input_schema: obj(
        {
          runId: str("Opcjonalne ID konkretnego zadania Autopilota (bez ID zwraca listę ostatnich misji)"),
          repoPath: str("Opcjonalna ścieżka do repozytorium"),
        },
        [],
      ),
    },
    run: async (args) => {
      const a = args as { runId?: string; repoPath?: string };
      const { getForgeRun, listForgeRuns } = await import("./forgeClient");
      const repoPath = a.repoPath ? String(a.repoPath) : undefined;
      if (a.runId) {
        const { run } = await getForgeRun(String(a.runId), repoPath);
        const execLabel = run.activeExecutor ? `${run.activeExecutor.provider}/${run.activeExecutor.model}` : "brak";
        const passTests = (run.testResults || []).filter((t) => t.ok).length;
        const totalTests = (run.testResults || []).length;
        const lines = [
          `Autopilot ${run.id}: ${run.verdict || run.status.toUpperCase()} (${run.progressPct}%) · iteracje ${run.iteration}/${run.maxIterations}`,
          `Cel: ${run.goal}`,
          `Model: ${execLabel} · tier: ${run.activeIntelligenceTier || "-"} · zespół: ${run.teamComposition?.teamPattern || "-"}`,
          `Pliki (${run.modifiedFiles.length}): ${run.modifiedFiles.map((f) => f.path).join(", ") || "brak"} · Testy: ${passTests}/${totalTests}`,
        ];
        if (run.pendingDecision?.required) {
          lines.push(`⚠️ WYMAGANA DECYZJA: ${run.pendingDecision.title} — ${run.pendingDecision.reason}`);
        }
        if (run.finalResult) lines.push(`Wynik: ${run.finalResult}`);
        return lines.join("\n");
      }
      const { runs } = await listForgeRuns(repoPath);
      if (!runs.length) return "Brak zapisanych zadań JARVIS Autopilota.";
      return runs
        .slice(0, 6)
        .map((r) => `- ${r.id} [${r.verdict || r.status}] (${r.progressPct}%) ${r.goal.slice(0, 70)}${r.pendingDecision?.required ? " ⚠️ DECYZJA" : ""}`)
        .join("\n");
    },
  },
  {
    def: {
      name: "autopilot_decide",
      description: "Zatwierdź (approve) lub odrzuć (reject) zadanie JARVIS Autopilota wstrzymane w stanie waiting_approval. Zawsze wymaga wyraźnego potwierdzenia użytkownika.",
      input_schema: obj(
        {
          runId: str("ID misji oczekującej na decyzję"),
          decision: str("Decyzja użytkownika: approve lub reject"),
          repoPath: str("Opcjonalna ścieżka do repozytorium"),
        },
        ["runId", "decision"],
      ),
    },
    run: async (args) => {
      const a = args as { runId?: string; decision?: string; repoPath?: string };
      const decision = String(a.decision || "").toLowerCase() === "approve" ? "approve" : "reject";
      const { decideAutopilotRun } = await import("./forgeClient");
      const res = await decideAutopilotRun({
        runId: String(a.runId || ""),
        decision,
        repoPath: a.repoPath ? String(a.repoPath) : undefined,
      });
      return `Decyzja "${decision}" dla misji ${res.runId}: status=${res.status || (decision === "approve" ? "resumed" : "blocked")}${res.run?.finalResult ? ` · ${res.run.finalResult}` : ""}`;
    },
  },
  {
    def: {
      name: "autopilot_rollback",
      description: "Deterministycznie wycofaj wszystkie zmiany plików wprowadzone przez wybrane zadanie JARVIS Autopilota z migawki checkpointu.",
      input_schema: obj(
        {
          runId: str("ID zadania do cofnięcia"),
          repoPath: str("Opcjonalna ścieżka do repozytorium"),
        },
        ["runId"],
      ),
    },
    run: async (args) => {
      const a = args as { runId?: string; repoPath?: string };
      const { rollbackForgeRunClient } = await import("./forgeClient");
      const res = await rollbackForgeRunClient(String(a.runId || ""), a.repoPath ? String(a.repoPath) : undefined);
      return `↩ Rollback misji ${String(a.runId || "")}: przywrócono ${res.rollback.restoredCount} plik(ów).`;
    },
  },
  {
    def: {
      name: "forge_mission_control",
      description:
        "Pełne sterowanie modułem JARVIS Forge 10.0 (głosem i czatem): zlecanie zadań przez Auto-Router Złożoności w bezpiecznym Git worktree (enqueue_auto), natychmiastowe uruchomienie (run_now), wyjaśnienie który model do czego (route_explain / catalog), status kolejki i silników (status), otwarcie osobnego okna Forge IDE (open_window) oraz zastosowanie/odrzucenie łatki z worktree (apply_job / discard_job).",
      input_schema: obj(
        {
          action: str("Akcja: enqueue_auto | run_now | route_explain | catalog | status | open_window | apply_job | discard_job"),
          goal: str("Opis zadania programistycznego (wymagane dla enqueue_auto, run_now, route_explain)"),
          engine: str("Opcjonalny wymuszony silnik (domyślnie auto)"),
          preferZeroCost: { type: "boolean", description: "Gdy true, użyj wyłącznie darmowych modeli 0.00 PLN" },
          jobId: str("Opcjonalne ID zadania demona worktree dla apply_job lub discard_job"),
          repoPath: str("Opcjonalna ścieżka do repozytorium"),
        },
        ["action"],
      ),
    },
    run: async (args) => {
      const a = args as {
        action?: string;
        goal?: string;
        engine?: string;
        preferZeroCost?: boolean;
        jobId?: string;
        repoPath?: string;
      };
      const action = String(a.action || "status").trim().toLowerCase();
      const goal = String(a.goal || "").trim();
      const repoPath = a.repoPath ? String(a.repoPath) : undefined;
      const preferZeroCost = Boolean(a.preferZeroCost);

      if (action === "open_window") {
        const { openForgeWindowOnPc } = await import("./desktop");
        const res = await openForgeWindowOnPc();
        return res.ok
          ? (res.reused ? "Przywróciłem osobne okno Jarvis Forge IDE na pulpicie." : "Otworzyłem Jarvis Forge 10.0 w osobnym oknie IDE.")
          : `Nie udało się otworzyć osobnego okna Forge: ${res.error || "wymagany pulpit desktopowy Electron"}.`;
      }

      const fc = await import("./forgeClient");

      if (action === "catalog") {
        const res = await fc.getForgeModelCatalog();
        const lines = res.catalog.slice(0, 11).map((m) =>
          `• ${m.shortLabel} [${m.costBadge}, ${m.speedLabelPl}]: ${m.bestForPl}`,
        );
        return `Katalog modeli JARVIS Forge 10.0 (${res.catalog.length}):\n${lines.join("\n")}`;
      }

      if (action === "route_explain") {
        if (!goal) return "Podaj opis zadania, dla którego mam dobrać najlepszy model w Forge.";
        const routed = await fc.routeForgeTaskModel({ goal, preferZeroCost, repoPath });
        const freeAlt = routed.alternatives.find((alt) => alt.zeroCostStrict);
        const lines = [
          `Rekomendacja Forge Auto-Routera dla: „${goal}”`,
          `• Poziom trudności: ${routed.difficulty.labelPl} (${routed.difficulty.score}/100) · Typ: ${routed.intent.labelPl}`,
          `• Najlepszy model: ${routed.recommended.title} [${routed.recommended.costBadge}, ${routed.recommended.speedLabelPl}]`,
          `• Dlaczego: ${routed.recommended.reasonPl}`,
        ];
        if (freeAlt && freeAlt.id !== routed.recommended.id) {
          lines.push(`• Darmowa alternatywa 0.00 PLN: ${freeAlt.shortLabel}.`);
        }
        return lines.join("\n");
      }

      if (action === "enqueue_auto") {
        if (!goal) return "Podaj cel zadania do zlecenia w Jarvis Forge.";
        const routed = await fc.routeForgeTaskModel({ goal, preferZeroCost, repoPath });
        const chosenEngine = a.engine && a.engine !== "auto" ? a.engine : "auto";
        const enq = await fc.enqueueForgeDaemonJob({
          goal,
          engine: chosenEngine,
          preferZeroCost,
          repoPath,
        });
        if (!enq.ok || !enq.job) {
          return `Nie udało się zlecić zadania w Forge: ${enq.error || "serwer Forge (:3220) nie odpowiada"}.`;
        }
        return [
          `🔄 Zleciłem zadanie w Jarvis Forge w tle (${enq.job.id}) w izolowanym Git worktree.`,
          `• Dobrany model: ${enq.routed?.shortLabel || routed.recommended.shortLabel} [${enq.routed?.costBadge || routed.recommended.costBadge}]`,
          `• Trudność: ${routed.difficulty.labelPl} (${routed.difficulty.score}/100) · ${routed.recommended.reasonPl}`,
        ].join("\n");
      }

      if (action === "run_now") {
        if (!goal) return "Podaj cel zadania do natychmiastowego uruchomienia w Forge.";
        const routed = await fc.routeForgeTaskModel({ goal, preferZeroCost, repoPath });
        const targetEng = (a.engine && a.engine !== "auto" ? a.engine : routed.recommended.engine) as typeof routed.recommended.engine;
        if (targetEng === "forge_free_mesh") {
          const started = await fc.startAutopilotRun({
            goal,
            repoPath,
            costPolicy: preferZeroCost ? "zero_cost" : "zero_cost",
            initiatedBy: "agent",
          });
          return `🚀 Uruchomiłem Forge Free Autopilot (${started.runId || "?"}) · status: ${started.status}.`;
        }
        const runRes = await fc.runForgeHarness({
          harnessId: targetEng,
          prompt: goal,
          repoPath,
          mode: targetEng === "arena" ? "read_only" : routed.recommended.mode,
          agyModel: (targetEng === "antigravity" || targetEng === "claude_ultra") ? (routed.recommended.agyModel || undefined) : undefined,
          isolateInWorktree: true,
        });
        if (!runRes.ok) {
          return `Silnik ${targetEng} zgłosił błąd: ${runRes.error || runRes.stderr || "nieznany błąd"}.`;
        }
        return `✅ Silnik ${runRes.resolvedEngine || targetEng} zakończył pracę:\n${String(runRes.stdout || "Gotowe.").slice(0, 600)}`;
      }

      if (action === "apply_job" || action === "discard_job") {
        const listRes = await fc.listForgeDaemonJobs().catch(() => ({ ok: false, jobs: [] as Awaited<ReturnType<typeof fc.listForgeDaemonJobs>>["jobs"] }));
        const jobs = listRes.jobs || [];
        const targetId = String(a.jobId || "").trim()
          || jobs.find((j) => j.status === "READY_TO_APPLY")?.id
          || "";
        if (!targetId) {
          return "Brak gotowego zadania w tle (READY_TO_APPLY) do przetworzenia.";
        }
        if (action === "apply_job") {
          const res = await fc.applyForgeDaemonJob(targetId);
          return res.ok
            ? `✅ Zastosowałem zmiany z worktree (${targetId}, plików: ${res.appliedCount || 0}) do głównego repozytorium.`
            : `Nie udało się zastosować łatki ${targetId}: ${res.error || "konflikt"}.`;
        }
        const res = await fc.discardForgeDaemonJob(targetId);
        return res.ok
          ? `🗑 Odrzuciłem zadanie ${targetId} i posprzątałem izolowane worktree.`
          : `Nie udało się odrzucić zadania ${targetId}: ${res.error || "błąd"}.`;
      }

      // action === "status"
      const [jobsRes, runsRes, hRes] = await Promise.all([
        fc.listForgeDaemonJobs().catch(() => null),
        fc.listForgeRuns(repoPath).catch(() => null),
        fc.getForgeHarnessesStatus(repoPath).catch(() => null),
      ]);
      const jobs = jobsRes?.jobs || [];
      const runningCount = jobs.filter((j) => j.status === "RUNNING" || j.status === "QUEUED").length;
      const readyCount = jobs.filter((j) => j.status === "READY_TO_APPLY").length;
      const runs = runsRes?.runs || [];
      const harnessSummary = hRes?.ok ? `${hRes.summary.harnessesReady}/${hRes.summary.harnessesTotal} silników CLI gotowych` : "status CLI niedostępny";
      const lines = [
        `Status JARVIS Forge 10.0: ${harnessSummary}.`,
        `• Kolejka tła (Worktree): ${runningCount} pracuje/oczekuje, ${readyCount} gotowe do zastosowania.`,
        `• Ostatnie misje Autopilota: ${runs.length ? runs.slice(0, 3).map((r) => `${r.id} [${r.verdict || r.status}]`).join(", ") : "brak"}.`,
      ];
      if (readyCount > 0) {
        const latest = jobs.find((j) => j.status === "READY_TO_APPLY");
        if (latest) lines.push(`• Gotowa łatka: ${latest.id} — „${latest.goal.slice(0, 60)}” (${latest.changedFiles.length} plików).`);
      }
      return lines.join("\n");
    },
  },
  {
    def: {
      name: "forge_nonstop_queue",
      description: "Zarządzaj miesięczną kolejką autonomicznej pracy nad JARVIS-em 24/7 (0,00 PLN, auto-wznawianie po odnowieniu limitów free). Akcje: status | enable | disable | enqueue | run_next.",
      input_schema: obj(
        {
          action: str("status | enable | disable | enqueue | run_next"),
          title: str("Tytuł własnego zadania (dla action=enqueue)"),
          prompt: str("Treść promptu dla darmowych modeli (dla action=enqueue)"),
          priorityFront: { type: "boolean", description: "Czy wstawić na sam początek kolejki" },
          repoPath: str("Opcjonalna ścieżka repozytorium"),
        },
        ["action"],
      ),
    },
    run: async (args) => {
      const a = args as { action?: string; title?: string; prompt?: string; priorityFront?: boolean; repoPath?: string };
      const action = String(a.action || "status").trim().toLowerCase();
      const fc = await import("./forgeClient");
      if (action === "enable" || action === "disable") {
        const st = await fc.updateNonstopQueueConfig({ enabled: action === "enable", repoPath: a.repoPath });
        if (!st.ok) return `Nie udało się zmienić stanu kolejki 24/7: ${st.error || "Forge offline"}.`;
        return action === "enable"
          ? `🟢 Włączyłem autonomiczną kolejkę 24/7 nad JARVIS-em (0,00 PLN). W kolejce: ${st.counts?.pending ?? 0}/${st.counts?.total ?? 120}.`
          : `⏸ Wstrzymałem autonomiczną kolejkę 24/7 nad JARVIS-em — wszystkie darmowe limity są teraz zarezerwowane dla Twoich projektów.`;
      }
      if (action === "enqueue") {
        const r = await fc.enqueueNonstopCustomTask({
          title: String(a.title || "").trim() || "Własne zadanie",
          prompt: String(a.prompt || "").trim(),
          priorityFront: a.priorityFront !== false,
          repoPath: a.repoPath,
        });
        return r.ok ? `➕ Dodałem do kolejki 24/7: „${r.task?.title}”.` : `Nie udało się dodać zadania: ${r.error || "błąd"}.`;
      }
      if (action === "run_next") {
        const r = await fc.triggerNonstopQueueTick(a.repoPath);
        return r.started ? "▶ Uruchomiłem następne zadanie z kolejki 24/7 w izolowanym Git worktree (0,00 PLN)." : `Status: ${r.reason || r.error || "oczekiwanie"}.`;
      }
      const st = await fc.fetchNonstopQueueStatus(a.repoPath);
      if (!st.ok) return `Kolejka 24/7 niedostępna: ${st.error || "serwer Forge :3220 offline"}.`;
      return [
        `Kolejka 24/7 (0,00 PLN, Epoka #${st.epoch ?? 1}): ${st.config?.enabled ? "WŁĄCZONA" : "WYŁĄCZONA"} · stan: ${st.queueState}.`,
        `• Ukończono: ${st.counts?.completed ?? 0}/${st.counts?.total ?? 120} · oczekuje: ${st.counts?.pending ?? 0} · gotowe w Worktree: ${st.counts?.readyToApply ?? 0}.`,
        st.nextQuotaResumeAt ? `• Auto-wznowienie po odnowieniu limitu free: ${st.nextQuotaResumeAt}.` : "",
        st.lastSummary ? `• Ostatni stan: ${st.lastSummary}` : "",
      ].filter(Boolean).join("\n");
    },
  },
  // --- Polimatyczny Arsenał Umiejętności i Uniwersalny Doktor Błędów (lazy-loaded z polymathSkills.ts) ---
  {
    def: {
      name: "diagnose_and_fix_error",
      description: "Uniwersalny Doktor Błędów: zdiagnozuj dowolny komunikat błędu, stack trace (JS/TS/Python/Git/HTTP/Ollama/Forge/CORS) lub problem działania JARVIS-a i zwróć natychmiastową przyczynę, kroki naprawy oraz opcjonalnie uruchom Auto-Naprawę (`autoFix: true`).",
      input_schema: obj(
        {
          error: str("Pełna treść błędu, logu lub stack trace"),
          context: str("Opcjonalny kontekst (moduł, plik, narzędzie)"),
          autoFix: { type: "boolean", description: "Czy od razu uruchomić Auto-Naprawę ustawień JARVIS-a" },
        },
        ["error"],
      ),
    },
    run: async (args) => {
      const { diagnoseAndFixErrorTool } = await import("./polymathSkills");
      return diagnoseAndFixErrorTool(args);
    },
  },
  {
    def: {
      name: "system_health_repair",
      description: "Przeskanuj dziennik niezawodności i ostatnich błędów sesji JARVIS-a, podaj gotowe rozwiązania dla każdego błędu i wykonaj bezpieczną Auto-Naprawę (`autoFix`).",
      input_schema: obj(
        {
          autoFix: { type: "boolean", description: "Domyślnie true — uruchom automatyczną naprawę połączeń i wyboru mózgu" },
        },
      ),
    },
    run: async (args) => {
      const { runSystemHealthRepair } = await import("./polymathSkills");
      return runSystemHealthRepair(args);
    },
  },
  {
    def: {
      name: "colab_stats_and_limits",
      description:
        "Sprawdź statystyki zużycia kredytów Google Colab GPU (dziś/tydzień/miesiąc/sesja, pozostałe godziny na T4/L4/A100/H100), sprawdź dostępne modele na GPU (list_models), przełącz model na żywo na Colabie bez ponownego parowania (switch_model), zmień limity CU użytkownika (set_limits) lub odłącz sesję (disconnect).",
      input_schema: obj(
        {
          action: str("Akcja: status (domyślna) | list_models | switch_model | set_limits | disconnect"),
          modelId: str("ID lub fragment nazwy modelu do przełączenia na żywo na GPU Colab (dla action='switch_model', np. 'Bielik', 'Dolphin', 'Qwen3-14B', 'Coder')"),
          totalPoolCu: num("Opcjonalny lokalny limit budżetu CU; nie jest saldem ani limitem wykrytym z konta Google"),
          sessionLimitCu: num("Limit CU na jedną sesję (0 = wyłączony)"),
          dailyLimitCu: num("Limit dzienny CU (0 = wyłączony)"),
          monthlyLimitCu: num("Limit miesięczny CU (0 = wyłączony)"),
          autoDisconnectOnLimit: { type: "boolean", description: "Auto-odłączenie Colaba po osiągnięciu limitu" },
          activeAccountLabel: str("Etykieta aktywnej puli, np. Konto 1 .. Konto 5"),
        },
        [],
      ),
    },
    run: async (args) => {
      const a = args as {
        action?: string;
        modelId?: string;
        totalPoolCu?: number;
        sessionLimitCu?: number;
        dailyLimitCu?: number;
        monthlyLimitCu?: number;
        autoDisconnectOnLimit?: boolean;
        activeAccountLabel?: string;
      };
      const {
        getColabUsageSummary,
        pushLiveColabLimits,
        setColabBudgetConfig,
      } = await import("./colabTelemetry");
      const { checkActiveColabHealth, disconnectColab, getColabBaseUrl, isColabConfigured } = await import("./colabConnect");
      const { fetchColabModelCatalog, switchColabModelLive } = await import("./modelHub");
      const action = String(a.action || "status").toLowerCase();

      if (action === "list_models") {
        const list = await fetchColabModelCatalog(4500);
        return [
          "🧠 Modele Google Colab GPU (dopasowanie do VRAM):",
          ...list.map((m) => `${m.active ? "🟢" : m.fits ? "⚪" : "🔒"} ${m.badge} ${m.label} (${m.id}) — ~${m.estVramGb} GB VRAM · ${m.tagline}${m.fits ? "" : " [za mało VRAM]"}`),
        ].join("\n");
      }

      if (action === "switch_model" && a.modelId) {
        const query = String(a.modelId).trim().toLowerCase();
        const list = await fetchColabModelCatalog(4500);
        const match =
          list.find((m) => m.id.toLowerCase() === query) ||
          list.find((m) => m.id.toLowerCase().includes(query) || m.label.toLowerCase().includes(query));
        const targetId = match ? match.id : String(a.modelId).trim();
        const sw = await switchColabModelLive(targetId);
        return sw.message;
      }

      if (action === "disconnect") {
        await disconnectColab();
        return "🔌 Odłączono Google Colab GPU — zużycie CU zatrzymane po stronie JARVIS-a (pamiętaj zatrzymać komórkę ▶ w Colabie).";
      }

      const hasPatch =
        a.totalPoolCu !== undefined ||
        a.sessionLimitCu !== undefined ||
        a.dailyLimitCu !== undefined ||
        a.monthlyLimitCu !== undefined ||
        a.autoDisconnectOnLimit !== undefined ||
        a.activeAccountLabel !== undefined;

      let liveSyncNote = "";
      if (action === "set_limits" || hasPatch) {
        const cfg = setColabBudgetConfig({
          ...(a.totalPoolCu !== undefined ? { totalPoolCu: a.totalPoolCu } : {}),
          ...(a.sessionLimitCu !== undefined ? { sessionLimitCu: a.sessionLimitCu } : {}),
          ...(a.dailyLimitCu !== undefined ? { dailyLimitCu: a.dailyLimitCu } : {}),
          ...(a.monthlyLimitCu !== undefined ? { monthlyLimitCu: a.monthlyLimitCu } : {}),
          ...(a.autoDisconnectOnLimit !== undefined ? { autoDisconnectOnLimit: a.autoDisconnectOnLimit } : {}),
          ...(a.activeAccountLabel !== undefined ? { activeAccountLabel: a.activeAccountLabel } : {}),
        });
        if (isColabConfigured() && a.sessionLimitCu && a.sessionLimitCu > 0) {
          const pushed = await pushLiveColabLimits({
            baseUrl: getColabBaseUrl(),
            token: String(store.settings.keys?.modal || "").trim(),
            cuLimit: cfg.sessionLimitCu,
          });
          liveSyncNote = pushed.ok ? " (zsynchronizowano również na żywo z serwerem Colab!)" : "";
        }
      }

      if (isColabConfigured()) {
        await checkActiveColabHealth(3500).catch(() => {});
      }
      const s = getColabUsageSummary(store.settings.modalUrl);
      const hrs = s.hoursRemaining
        .filter((h) => h.gpu === "L4" || h.gpu === "A100 40GB" || h.gpu === "H100")
        .filter((h) => h.hours !== null && h.rateCuPerHour !== null)
        .map((h) => `${h.gpu}: ~${h.hours} h`)
        .join(" · ");
      return [
        `🚀 Google Colab GPU — Statystyki i Limity (${s.config.activeAccountLabel})${liveSyncNote}`,
        `• Zużycie CU (${s.usageMeasurement}): dziś ${s.todayCu} CU · 7 dni ${s.weekCu} CU · 30 dni ${s.monthCu} CU · łącznie ${s.allTimeCu} CU`,
        `• ${s.balanceSource === "cli_real" ? "Rzeczywiste saldo (Colab CLI)" : s.balanceSource === "manual" ? "Saldo wpisane ręcznie" : s.balanceSource === "configured_budget" ? "Pozostały lokalny budżet" : "Saldo konta nieznane"}: ${s.remainingPoolCu ?? "—"} CU${s.balanceSource === "configured_budget" ? ` (limit ${s.config.totalPoolCu} CU)` : ""}`,
        s.envelopes?.localBudgetRemaining.value !== null && s.balanceSource !== "configured_budget"
          ? `• Osobny lokalny budżet ochronny: ${s.envelopes.localBudgetRemaining.value} CU (pula ${s.config.totalPoolCu} CU)`
          : "",
        `• Limity: sesja ${s.config.sessionLimitCu || "brak"} CU · dzień ${s.config.dailyLimitCu || "brak"} CU · miesiąc ${s.config.monthlyLimitCu || "brak"} CU · auto-odłączenie: ${s.config.autoDisconnectOnLimit ? "WŁ" : "WYŁ"}`,
        `• Prognoza godzin przy jawnie skonfigurowanej stawce: ${hrs || "nieznana"}`,
        s.activeSession
          ? `• Aktywna sesja: ${s.activeSession.gpu} · ${s.activeSession.model} · ${s.activeSession.cuSpent} CU · ${s.activeSession.calls} zapytań`
          : "• Brak aktywnej sesji Colab w tej chwili.",
        s.limits.reason ? `• ⚠ ${s.limits.reason}` : "",
      ]
        .filter(Boolean)
        .join("\n");
    },
  },
  {
    def: {
      name: "jarvis_self_repair",
      description:
        "Wielopoziomowa autonomiczna samonaprawa JARVIS-a: quick (runtime, reset blokad, Colab, głos), full (+ audyt i budzenie usług Android APK / Ubuntu Desktop), code_fix (bezpieczna naprawa kodu JARVIS-a przez Jarvis Forge Autopilot z checkpointem i testami).",
      input_schema: obj(
        {
          level: str("Poziom: quick | full (domyślny) | code_fix"),
          problem: str("Opcjonalny opis problemu do naprawienia w kodzie (dla level='code_fix')"),
        },
        [],
      ),
    },
    run: async (args) => {
      const a = args as { level?: string; problem?: string };
      const lvl = a.level === "quick" || a.level === "code_fix" ? a.level : "full";
      const { runAutonomousSelfRepair } = await import("./selfRepairAgent");
      const rep = await runAutonomousSelfRepair({ level: lvl, problemDescription: a.problem });
      return [rep.summary, ...rep.steps.map((s) => `• ${s}`)].join("\n");
    },
  },
  {
    def: {
      name: "jarvis_quick_setup",
      description:
        "1-klikowa konfiguracja całego JARVIS-a pod wybrany profil: colab_ultra (maksymalna moc z Google Colab + ochrona CU), android_apk (autonomia na telefonie w terenie) albo ubuntu_full (Ubuntu Desktop + Ollama + Live + Forge + OMNI-PILOT).",
      input_schema: obj(
        {
          profile: str("Profil: colab_ultra | android_apk | ubuntu_full"),
        },
        ["profile"],
      ),
    },
    run: async (args) => {
      const a = args as { profile?: string };
      const raw = String(a.profile || "colab_ultra").toLowerCase();
      const profile = raw.includes("ubuntu") ? "ubuntu_full" : raw.includes("apk") || raw.includes("android") ? "android_apk" : "colab_ultra";
      const { applyQuickSetupProfile } = await import("./selfRepairAgent");
      const res = applyQuickSetupProfile(profile);
      return `${res.summary}\n${res.changes.map((c) => `• ${c}`).join("\n")}`;
    },
  },
  {
    def: {
      name: "ubuntu_apk_bridge",
      description:
        "Sprawdź gotowość platformy (Android APK: Accessibility/głos/Colab; Ubuntu Desktop: OMNI-PILOT/Ollama/JARVIS Live :3230/Forge :3210) i opcjonalnie automatycznie uruchom lokalne usługi Ubuntu.",
      input_schema: obj(
        {
          wakeServices: { type: "boolean", description: "Czy spróbować automatycznie uruchomić lokalne usługi Ubuntu (domyślnie true)" },
        },
        [],
      ),
    },
    run: async (args) => {
      const a = args as { wakeServices?: boolean };
      const { auditAndWakePlatform } = await import("./selfRepairAgent");
      const res = await auditAndWakePlatform({ wakeServices: a.wakeServices !== false });
      return [
        res.summary,
        ...res.checks.map((c) => `${c.ok ? "✅" : "⚠️"} ${c.label}: ${c.detail}${c.fixHint ? ` (naprawa: ${c.fixHint})` : ""}`),
      ].join("\n");
    },
  },
  {
    def: {
      name: "decision_matrix",
      description: "Wielokryterialna Macierz Decyzji + Wartość Oczekiwana (EV) + Pre-Mortem: porównaj 2 lub więcej opcji życiowych/biznesowych/technicznych według kryteriów z wagami oraz prawdopodobieństwa sukcesu i zysku/straty.",
      input_schema: obj(
        {
          goal: str("Cel podejmowanej decyzji"),
          options: {
            type: "array",
            description: "Lista opcji do porównania (min. 2)",
            items: {
              type: "object",
              properties: {
                name: str("Nazwa opcji"),
                scores: { type: "object", description: "Oceny 0-10 dla kryteriów, np. { zysk: 8, szybkosc: 7 }" },
                probability: num("Szacowane prawdopodobieństwo sukcesu (0-1 lub 0-100%)"),
                upside: num("Potencjalna korzyść kwotowa przy sukcesie"),
                downside: num("Potencjalna strata przy niepowodzeniu"),
                notes: str("Dodatkowa uwaga"),
              },
              required: ["name"],
            },
          },
          criteria: {
            type: "array",
            description: "Kryteria i ich wagi (np. [{ name: 'zysk', weight: 3 }])",
            items: {
              type: "object",
              properties: { name: str("Nazwa kryterium"), weight: num("Waga kryterium (np. 1-5)") },
              required: ["name"],
            },
          },
          reversible: { type: "boolean", description: "Czy decyzja jest łatwo odwracalna (drzwi dwukierunkowe)" },
        },
        ["goal", "options"],
      ),
    },
    run: async (args) => {
      const { evaluateDecisionMatrix } = await import("./polymathSkills");
      return evaluateDecisionMatrix(args);
    },
  },
  {
    def: {
      name: "mental_model_advisor",
      description: "Dobierz najtrafniejsze modele mentalne (z bazy 66 modeli: Płot Chestertona, Prawo Goodharta, Strategia Sztangi, ZOPA, Ergodyczność itd.) i wykryj pułapki poznawcze w opisanym dylemacie.",
      input_schema: obj(
        {
          problem: str("Opis problemu, decyzji lub sytuacji do przeanalizowania"),
          maxModels: num("Liczba modeli mentalnych (2–6, domyślnie 4)"),
        },
        ["problem"],
      ),
    },
    run: async (args) => {
      const { adviseMentalModels } = await import("./polymathSkills");
      return adviseMentalModels(args);
    },
  },
  {
    def: {
      name: "financial_calculator",
      description: "Precyzyjny kalkulator finansowy: 1) `compound` (procent składany + podatek Belki + realna siła nabywcza po inflacji), 2) `loan` (rata równa kredytu, suma odsetek i oszczędność z nadpłat), 3) `vat_b2b` (Netto↔Brutto VAT, marża vs narzut, próg rentowności Break-Even).",
      input_schema: obj({
        mode: str("Tryb obliczeń: compound | loan | vat_b2b"),
        initial: num("Kapitał początkowy PLN (dla compound)"),
        monthly: num("Miesięczna dopłata PLN (dla compound)"),
        principal: num("Kwota kredytu PLN (dla loan)"),
        extraMonthlyPayment: num("Miesięczna nadpłata kredytu PLN (dla loan)"),
        annualRatePct: num("Oprocentowanie roczne w % (np. 7.5)"),
        years: num("Okres w latach"),
        months: num("Okres w miesiącach (opcjonalnie zamiast lat)"),
        inflationPct: num("Średnia roczna inflacja w % (dla compound)"),
        amount: num("Kwota faktury/ceny PLN (dla vat_b2b)"),
        amountType: str("netto lub brutto (dla vat_b2b)"),
        vatRatePct: num("Stawka VAT w % — np. 23, 8, 5, 0"),
        unitCost: num("Koszt jednostkowy netto PLN (do marży i narzutu)"),
        fixedCosts: num("Miesięczne koszty stałe PLN (do progu Break-Even)"),
      }),
    },
    run: async (args) => {
      const { runFinancialCalculator } = await import("./polymathSkills");
      return runFinancialCalculator(args);
    },
  },
  {
    def: {
      name: "unit_and_time_converter",
      description: "Konwerter 45+ jednostek fizycznych i cyfrowych (długość, masa, temperatura °C/°F/K, prędkość, powierzchnia, objętość, energia kWh/kcal, moc kW/KM, ciśnienie bar/PSI, dane MB/GB/TB + czas transferu Mb/s) oraz kalkulator dni kalendarzowych/roboczych i stref czasowych świata.",
      input_schema: obj({
        value: num("Wartość liczbowa do przeliczenia"),
        from: str("Jednostka źródłowa (np. kmh, c, kwh, gb, lb, mi, ha, bar)"),
        to: str("Jednostka docelowa (np. ms, f, kcal, mb, kg, km, m2, psi)"),
        speedMbps: num("Opcjonalna prędkość łącza Mb/s dla czasu pobrania pliku"),
        dateA: str("Data początkowa RRRR-MM-DD (dla obliczeń na datach)"),
        dateB: str("Data końcowa RRRR-MM-DD (różnica dni i dni roboczych)"),
        addDays: num("Dodaj/odejmij liczbę dni od dateA"),
        toTz: str("Docelowa strefa czasowa IANA, np. America/New_York, Asia/Tokyo, UTC"),
        isoTime: str("Opcjonalny czas ISO do konwersji strefy"),
      }),
    },
    run: async (args) => {
      const { convertUnitsAndTime } = await import("./polymathSkills");
      return convertUnitsAndTime(args);
    },
  },
  {
    def: {
      name: "data_swiss_knife",
      description: "Szwajcarski Scyzoryk Danych: 1) `stats` (suma, średnia, mediana, P95, odchylenie standardowe z liczb), 2) `validate_pl` (walidacja sum kontrolnych NIP, REGON, PESEL i rachunku IBAN/NRB), 3) `json_repair` (naprawa i formatowanie JSON), 4) `csv_to_md` / `json_to_csv`.",
      input_schema: obj({
        operation: str("Operacja: stats | validate_pl | nip | regon | pesel | iban | json_repair | csv_to_md | json_to_csv"),
        data: str("Dane tekstowe, numer NIP/PESEL/IBAN, JSON lub CSV"),
        numbers: { type: "array", items: { type: "number" }, description: "Opcjonalna tablica liczb do statystyki" },
      }),
    },
    run: async (args) => {
      const { runDataSwissKnife } = await import("./polymathSkills");
      return runDataSwissKnife(args);
    },
  },
  {
    def: {
      name: "dev_codec_inspector",
      description: "Inspektor Deweloperski (100% offline): dekodowanie i sprawdzanie wygasania tokenów JWT (`jwt_decode`), Base64 UTF-8 (`base64_encode`/`base64_decode`), URL codec, skrót kryptograficzny `sha256`, generator `uuid`, wyjaśnianie wyrażeń `cron_explain` oraz tester `regex_test`.",
      input_schema: obj({
        operation: str("Operacja: jwt_decode | base64_encode | base64_decode | url_encode | url_decode | sha256 | uuid | cron_explain | regex_test"),
        text: str("Tekst wejściowy, token JWT lub wyrażenie Cron"),
        pattern: str("Wzorzec wyrażenia regularnego (dla regex_test)"),
        flags: str("Flagi regex (np. gi)"),
        sample: str("Tekst próbki do przetestowania regexem"),
        count: num("Liczba UUID do wygenerowania (1–10)"),
      }),
    },
    run: async (args) => {
      const { runDevCodecInspector } = await import("./polymathSkills");
      return runDevCodecInspector(args);
    },
  },
  {
    def: {
      name: "text_intelligence",
      description: "Inteligencja Tekstu i Audytor Umów: statystyki czytania/mowy, wyłuskiwanie kwot/terminów/zobowiązań oraz skaner czerwonych flag w umowach i ofertach (kary umowne, brak limitu odpowiedzialności, auto-przedłużenie, zakaz konkurencji, prawa autorskie) z gotowymi bezpiecznymi poprawkami.",
      input_schema: obj(
        {
          text: str("Treść umowy, oferty, pisma lub artykułu"),
          mode: str("Tryb: auto | contract_audit | extract_actions | summary_stats"),
        },
        ["text"],
      ),
    },
    run: async (args) => {
      const { analyzeTextIntelligence } = await import("./polymathSkills");
      return analyzeTextIntelligence(args);
    },
  },
  {
    def: {
      name: "negotiation_playbook",
      description: "Strateg Negocjacji (Chris Voss + Harvard): wylicza Kotwicę otwarcia, próg Walk-Away, strefę ZOPA, drabinę ustępstw oraz gotowy skrypt rozmowy z empatią taktyczną i pytaniami kalibrowanymi.",
      input_schema: obj(
        {
          role: str("Twoja rola: seller (sprzedający/zleceniobiorca/podwyżka) lub buyer (kupujący)"),
          targetPrice: num("Twój docelowy wynik finansowy"),
          walkAwayPrice: num("Twój nieprzekraczalny próg odejścia od stołu"),
          counterpartyOffer: num("Opcjonalna kwota zaproponowana przez drugą stronę"),
          batna: str("Twoja najlepsza alternatywa (plan B), jeśli nie dojdzie do umowy"),
          context: str("Krótki opis przedmiotu negocjacji"),
        },
        ["targetPrice"],
      ),
    },
    run: async (args) => {
      const { buildNegotiationPlaybook } = await import("./polymathSkills");
      return buildNegotiationPlaybook(args);
    },
  },
  {
    def: {
      name: "feynman_tutor",
      description: "Mistrzowski Tutor Feynmana: rozkłada trudne pojęcie na prostą intuicję, analogię fizyczną, pytania obnażające luki w rozumieniu i plan powtórek (opcjonalnie zapisuje fiszki SM-2 przy `saveFlashcards: true`).",
      input_schema: obj(
        {
          topic: str("Pojęcie lub temat do głębokiego zrozumienia"),
          saveFlashcards: { type: "boolean", description: "Czy zapisać od razu 2 fiszki kontrolne SM-2" },
        },
        ["topic"],
      ),
    },
    run: async (args) => {
      const { buildFeynmanLesson } = await import("./polymathSkills");
      return buildFeynmanLesson(args);
    },
  },
  {
    def: {
      name: "voice_confirm_popup",
      description:
        "Kliknij przycisk Akceptuj / Zezwól / Potwierdź / Tak / OK (lub Anuluj / Odmów) w wyskakującym oknie dialogowym na ekranie Ubuntu, Windows lub Androida albo w aktywnym oknie zgody JARVISA, gdy użytkownik mówi „potwierdzam”, „akceptuj”, „zatwierdź” lub „anuluj”.",
      input_schema: obj(
        {
          decision: { type: "string", enum: ["accept", "cancel"], description: "Decyzja: accept (Akceptuj/Potwierdź/Tak/OK) albo cancel (Anuluj/Odmów)" },
          button_label: str("Opcjonalna dokładna etykieta przycisku do kliknięcia (np. Akceptuj, Zezwól, Potwierdź)"),
        },
        [],
      ),
    },
    run: async (args) => {
      const a = args as { decision?: "accept" | "cancel"; button_label?: string };
      const decision: "accept" | "cancel" = a.decision === "cancel" ? "cancel" : "accept";
      const { tryResolveInAppPopupByVoice, clickExternalPopupByVoice, hasAnyInAppPopupOpen } = await import("./voicePopupClicker");
      if (hasAnyInAppPopupOpen()) {
        const resInApp = await tryResolveInAppPopupByVoice(decision === "cancel" ? "anuluj" : "potwierdzam");
        if (resInApp.handled) {
          return resInApp.message || (decision === "cancel" ? "Anulowano okno." : "Zatwierdzono okno.");
        }
      }
      const ext = await clickExternalPopupByVoice(decision, { customLabel: a.button_label });
      return ext.message;
    },
  },
  {
    def: {
      name: "discover_domain_tools",
      description:
        "2-poziomowe odkrywanie narzędzi JARVIS dla wybranej domeny (desktop, android, coding, memory, web, mail, finance, sales, calendar, drive) bez zrzucania wszystkich 170+ schematów.",
      input_schema: obj(
        {
          domain: str("Nazwa domeny: desktop, android, coding, memory, mail, finance, sales, calendar, drive, productivity, system"),
        },
        ["domain"],
      ),
    },
    run: async (args) => {
      const a = args as { domain?: string };
      const { listToolsForDomain } = await import("./toolSelector");
      const found = listToolsForDomain(String(a.domain || ""), toolDefs);
      if (!found.matched) {
        return `Nieznana domena „${found.domain}”. Dostępne domeny: ${found.availableDomains.join(", ")}.`;
      }
      return `Domena ${found.domain} (${found.tools.length} narzędzi):\n` +
        found.tools.map((t) => `- ${t.name}: ${t.description}`).join("\n");
    },
  },
  {
    def: {
      name: "jarvis_delegate_task",
      description:
        "Deleguj złożone lub wieloetapowe zadanie (analiza błędów, programowanie, planowanie DAG, audyt, naprawy) do mózgu wykonawczego Qwen3.8-27B Dual Cortex, podczas gdy Gemini Live nadal swobodnie rozmawia z użytkownikiem.",
      input_schema: obj(
        {
          goal: str("Konkretny cel zadania do wykonania i zweryfikowania"),
          taskType: str("Typ zadania: coding, debugging, planning, research, automation, reasoning"),
          profile: str("Opcjonalny profil: AUTO, NORMAL (L4) lub DEEP (A100)"),
          contextSummary: str("Krótki kontekst z bieżącej rozmowy (bez całej historii)"),
          idempotencyKey: str("Opcjonalny klucz idempotencji zapobiegający duplikatom"),
        },
        ["goal", "taskType"],
      ),
    },
    run: async (args) => {
      const a = args as {
        goal?: string;
        taskType?: string;
        profile?: "AUTO" | "NORMAL" | "DEEP";
        contextSummary?: string;
        idempotencyKey?: string;
      };
      const goal = String(a.goal || "").trim();
      if (!goal) return "Brak celu zadania (goal).";
      const { delegateTaskToQwen } = await import("./qwenDualCortex");
      const { confirmed, failed } = await import("./actionOutcome");
      const { selectToolsTwoTier } = await import("./toolSelector");
      const allowedCaps = selectToolsTwoTier(goal, toolDefs, { maxTools: 20 }).map((d) => d.name);

      const res = await delegateTaskToQwen(
        {
          turnId: getActiveTurnScope()?.turnId || `live_${Date.now().toString(36)}`,
          goal,
          taskType: String(a.taskType || "reasoning"),
          profile: a.profile === "DEEP" || a.profile === "NORMAL" ? a.profile : "AUTO",
          context: a.contextSummary ? String(a.contextSummary) : undefined,
          availableCapabilities: allowedCaps,
          idempotencyKey: a.idempotencyKey ? String(a.idempotencyKey) : undefined,
        },
        {
          planWithQwen: async (req) => ({
            goal: req.goal,
            steps: [
              {
                id: "s1_analyze",
                intent: `Analiza zadania (${req.taskType}): ${req.goal}`,
                tool: allowedCaps.includes("project_knowledge") ? "project_knowledge" : "get_jarvis_status",
                arguments: allowedCaps.includes("project_knowledge") ? { question: req.goal } : {},
                successCriteria: "Pobrano kontekst wykonawczy i potwierdzono stan.",
              },
            ],
            confidence: 0.8,
          }),
          toolExists: (toolName) => Object.prototype.hasOwnProperty.call(executors, toolName),
          riskOf,
          execTool: async (toolName, toolArgs) => {
            const out = await runTool(toolName, toolArgs, { objective: goal });
            const err = /^(?:błąd|nie udało|anulowano|nieznane narzędzie)/i.test(out.trim());
            return {
              outcome: err ? failed(out, toolName) : confirmed({ source: toolName, message: out.slice(0, 200) }),
              output: out,
            };
          },
        },
      );
      return `[Cortex B · ${res.activeBrain} | Stan: ${res.state}] ${res.result}${res.notice ? `\n${res.notice}` : ""}`;
    },
  },
  // === JARVIS v6.3 WOW Operator Tools ===
  {
    def: {
      name: "operator_capabilities",
      description: "OPERATOR (Capability Registry, read-only): sprawdź rzeczywistą gotowość wszystkich 12 podsystemów JARVIS-a (ekran/Wayland, okna, OMNI-PILOT, tmux, Pobrane, schowek, przeglądarka, AI, misje, Smart Guardian, n8n, MCP).",
      input_schema: obj({}),
    },
    run: async () => {
      const { evaluateCapabilitiesSnapshot } = await import("./capabilityRegistry");
      const rep = await evaluateCapabilitiesSnapshot();
      const rows = rep.capabilities.map((c) => `• [${c.status}] ${c.label} (${c.backend}): ${c.detail}`);
      return `${rep.summary}\n${rows.join("\n")}`;
    },
  },
  {
    def: {
      name: "operator_workbench",
      description: "OPERATOR (JARVIS WORKBENCH): jednym poleceniem przygotuj stanowisko pracy — zweryfikuj usługi/Ollama/:3230, sprawdź lub utwórz trwałą sesję tmux, zbadaj repozytorium i opcjonalnie otwórz aplikacje.",
      input_schema: obj({
        openApps: { type: "boolean", description: "true = uruchom dodatkowo terminal/edytor" },
        projectDir: str("Opcjonalny katalog projektu wewnątrz $HOME"),
        tmuxSession: str("Nazwa roboczej sesji tmux (domyślnie jarvis-work)"),
      }),
    },
    run: async ({ openApps, projectDir, tmuxSession }) => {
      const { runJarvisWorkbench } = await import("./operatorExtensions");
      const res = await runJarvisWorkbench({
        openApps: Boolean(openApps),
        projectDir: projectDir ? String(projectDir) : undefined,
        tmuxSession: tmuxSession ? String(tmuxSession) : undefined,
      });
      return res.summary;
    },
  },
  {
    def: {
      name: "operator_smart_guardian",
      description: "OPERATOR (SMART GUARDIAN, read-only): przeskanuj Pobrane, miejsce na dysku, Ollama, :3230, dziennik błędów aplikacji (errorLog) oraz kolejki zatwierdzeń i podaj konkretne rekomendacje napraw.",
      input_schema: obj({
        scanDesktop: { type: "boolean", description: "Domyślnie true — wykonuje świeży skan" },
      }),
    },
    run: async ({ scanDesktop }) => {
      const { runSmartGuardianSweep } = await import("./operatorExtensions");
      const res = await runSmartGuardianSweep({ scanDesktop: scanDesktop !== false });
      return res.summary;
    },
  },
  {
    def: {
      name: "operator_one_command_mission",
      description: "OPERATOR (ONE COMMAND MISSION): zamień jedno polecenie użytkownika w wieloetapowy plan misji DAG w MissionManagerze z automatycznym uruchamianiem, checkpointami i wznawianiem.",
      input_schema: obj({
        command: str("Polecenie naturalnym językiem opisujące kroki do wykonania"),
        autoStart: { type: "boolean", description: "Domyślnie true — uruchom natychmiast" },
      }, ["command"]),
    },
    run: async ({ command, autoStart }) => {
      const { planAndRunOneCommandMission } = await import("./operatorExtensions");
      const m = await planAndRunOneCommandMission(String(command || ""), { autoStart: autoStart !== false });
      const done = m.steps.filter((s) => s.status === "completed").length;
      return `Misja One-Command „${m.title}” (${m.id}): status=${m.status}, kroki=${done}/${m.steps.length}${m.verificationSummary ? ` · ${m.verificationSummary}` : ""}`;
    },
  },
  {
    def: {
      name: "operator_research_report",
      description: "OPERATOR (RESEARCH MODE): wyszukaj w wielu źródłach, bezpiecznie odczytaj publiczne strony (bez wykonywania skryptów), porównaj wyniki i przygotuj raport Markdown z linkami (opcjonalnie zapisz jako notatkę).",
      input_schema: obj({
        query: str("Temat lub pytanie badawcze"),
        readTopPages: num("Ile najlepszych stron doczytać bezpiecznym czytnikiem (0-2, domyślnie 1)"),
        saveAsNote: { type: "boolean", description: "true = zapisz raport jako notatkę" },
      }, ["query"]),
    },
    run: async ({ query, readTopPages, saveAsNote }) => {
      const { runOperatorResearchMode } = await import("./operatorExtensions");
      const res = await runOperatorResearchMode(String(query || ""), {
        readTopPages: readTopPages != null ? Number(readTopPages) : 1,
        saveAsNote: Boolean(saveAsNote),
      });
      for (const s of res.sources.slice(0, 6)) {
        pushCitation({ title: s.title, url: s.url });
      }
      return res.markdownReport;
    },
  },
  {
    def: {
      name: "operator_self_repair",
      description: "OPERATOR (SELF-REPAIR): zdiagnozuj ostatnie błędy z dziennika i diagnostyki systemu, namierz moduł w bazie wiedzy projektu, uruchom bezpieczną samonaprawę i zweryfikuj rezultat.",
      input_schema: obj({
        errorText: str("Opcjonalny komunikat błędu do zdiagnozowania"),
        level: { type: "string", enum: ["quick", "full", "code_fix"], description: "Poziom naprawy (domyślnie full)" },
      }),
    },
    run: async ({ errorText, level }) => {
      const { runOperatorSelfRepair } = await import("./operatorExtensions");
      const res = await runOperatorSelfRepair({
        errorText: errorText ? String(errorText) : undefined,
        level: level === "quick" || level === "code_fix" ? level : "full",
      });
      return res.summary;
    },
  },
  {
    def: {
      name: "operator_clipboard_copilot",
      description: "OPERATOR (SMART CLIPBOARD COPILOT, read-only): przeanalizuj zawartość schowka systemowego (błąd/stacktrace, link WWW, JSON, NIP/PESEL/IBAN) z automatyczną redakcją sekretów.",
      input_schema: obj({}),
    },
    run: async () => {
      const { runSmartClipboardCopilot } = await import("./operatorExtensions");
      const res = await runSmartClipboardCopilot();
      return `[Schowek Copilot: ${res.kind}] ${res.insight}\nSugestia: ${res.suggestedAction}\n${res.untrustedObservation}`;
    },
  },
  {
    def: {
      name: "operator_full_unlock",
      description: "OPERATOR (PEŁNE ODBLOKOWANIE 100%): przełącz JARVIS-a w profil UNRESTRICTED (AUTONOMOUS), włącz 12h pełny zakres wykonania bez popupów, zatwierdź zaległe kroki misji i podepnij MCP (zachowuje ochronę haseł/112).",
      input_schema: obj({
        connectDesktopMcp: { type: "boolean", description: "true = automatycznie podepnij Local Desktop MCP na Ubuntu/Windows" },
      }),
    },
    run: async ({ connectDesktopMcp }) => {
      const { runFullAutonomyUnlock } = await import("./operatorExtensions");
      const res = await runFullAutonomyUnlock({ connectDesktopMcp: connectDesktopMcp !== false });
      return res.summary;
    },
  },
  {
    def: {
      name: "operator_showcase_demo",
      description: "OPERATOR (TRYB POPISOWY / SHOW-OFF DEMO): wykonaj 4-etapowy pokaz na żywo możliwości JARVIS-a (X-Ray systemu + 12 podsystemów, zweryfikowany terminal tmux, Narada 3 Mózgów i Snapshot Delta).",
      input_schema: obj({
        goal: str("Opcjonalny cel lub temat pokazu (np. Pokaz dla znajomego)"),
        speakOut: { type: "boolean", description: "true = dodatkowo odczytaj skrót pokazu głosem" },
      }),
    },
    run: async ({ goal, speakOut }) => {
      const { runOperatorShowcaseDemo } = await import("./operatorExtensions");
      const res = await runOperatorShowcaseDemo({
        goal: goal ? String(goal) : undefined,
        speakOut: Boolean(speakOut),
      });
      return res.markdownReport;
    },
  },
  {
    def: {
      name: "operator_omni_invoke",
      description: "OPERATOR (UNIWERSALNY MOST DO WSZYSTKICH NARZĘDZI): przeszukaj cały rejestr 195+ narzędzi JARVIS (`action: search`) albo uruchom dowolne narzędzie po nazwie (`action: invoke`, `toolName`, `args`) z zachowaniem RiskGuard.",
      input_schema: obj({
        action: { type: "string", enum: ["list", "search", "invoke"], description: "list, search lub invoke" },
        query: str("Słowo kluczowe do wyszukania narzędzia (dla action=search)"),
        toolName: str("Dokładna nazwa narzędzia do uruchomienia (dla action=invoke)"),
        args: { type: "object", description: "Argumenty JSON dla wywoływanego narzędzia" },
      }),
    },
    run: async ({ action, query, toolName, args }) => {
      const { runUniversalOmniToolInvoke } = await import("./operatorExtensions");
      return await runUniversalOmniToolInvoke({
        action: action === "list" || action === "search" || action === "invoke" ? action : undefined,
        query: query ? String(query) : undefined,
        toolName: toolName ? String(toolName) : undefined,
        args: args && typeof args === "object" && !Array.isArray(args) ? (args as Record<string, unknown>) : undefined,
      });
    },
  },
  // === Pełna autonomia pulpitu Linux/Ubuntu (Batch 2) ===
  {
    def: {
      name: "desktop_apps_list",
      description: "Wylistuj zainstalowane na komputerze aplikacje (.desktop) — pozwala znaleźć dokładną nazwę programu do uruchomienia.",
      input_schema: obj({
        query: str("Opcjonalny filtr nazwy aplikacji (np. 'firefox', 'office', 'pdf')"),
        limit: num("Maksymalna liczba pozycji (domyślnie 60)"),
      }),
    },
    run: async ({ query, limit }) => listInstalledAppsOnPc(query ? String(query) : undefined, limit ? Number(limit) : 60),
  },
  {
    def: {
      name: "desktop_files_read",
      description: "Bezpiecznie odczytaj plik tekstowy w katalogu domowym $HOME użytkownika (np. ~/MojeDane/notatka.txt, dokumenty/plan.md). Hasła i sekrety są zablokowane.",
      input_schema: obj({
        path: str("Ścieżka do pliku w $HOME (obsługuje ~/, pobrane/, pulpit/, dokumenty/, mojedane/)"),
        maxBytes: num("Limit bajtów odczytu (domyślnie 131072)"),
      }, ["path"]),
    },
    run: async ({ path, maxBytes }) => readLocalFileOnPc(String(path || ""), maxBytes ? Number(maxBytes) : undefined),
  },
  {
    def: {
      name: "desktop_files_write",
      description: "Zapisz lub dopisz plik tekstowy w katalogu użytkownika ($HOME, np. ~/MojeDane, ~/Dokumenty, ~/Pulpit) z weryfikacją po zapisie.",
      input_schema: obj({
        path: str("Ścieżka docelowa w $HOME"),
        content: str("Treść tekstowa do zapisania"),
        mode: { type: "string", enum: ["overwrite", "append", "create_only"], description: "Tryb zapisu" },
      }, ["path", "content"]),
    },
    run: async ({ path, content, mode }) =>
      writeLocalFileOnPc(
        String(path || ""),
        String(content ?? ""),
        mode === "append" || mode === "create_only" ? mode : "overwrite",
      ),
  },
  {
    def: {
      name: "desktop_files_manage",
      description: "Zarządzaj plikami/folderami w $HOME: utwórz folder (mkdir), kopiuj (copy), przenieś (move), zmień nazwę (rename) lub bezpiecznie przenieś do kosza Freedesktop (trash, bez trwałego usuwania).",
      input_schema: obj({
        action: { type: "string", enum: ["mkdir", "copy", "move", "rename", "trash"], description: "Operacja na ścieżce" },
        path: str("Ścieżka źródłowa lub katalog do utworzenia"),
        destination: str("Ścieżka docelowa (dla copy/move/rename)"),
      }, ["action", "path"]),
    },
    run: async ({ action, path, destination }) => {
      const a = action === "mkdir" || action === "copy" || action === "move" || action === "rename" || action === "trash" ? action : "mkdir";
      return manageLocalPathOnPc(a, String(path || ""), destination ? String(destination) : undefined);
    },
  },
  {
    def: {
      name: "desktop_display",
      description: "Steruj ekranem / monitorem X11 (xrandr): odczyt jasności (status), ustawienie jasności 20–150% (set_brightness), tryb nocny ciepły (night_on / night_off) lub reset.",
      input_schema: obj({
        action: { type: "string", enum: ["status", "set_brightness", "night_on", "night_off", "reset"], description: "Akcja ekranu" },
        percent: num("Jasność w % (20–150) dla set_brightness"),
        output: str("Opcjonalna nazwa wyjścia np. VGA-1"),
      }, ["action"]),
    },
    run: async ({ action, percent, output }) => {
      const a = action === "set_brightness" || action === "night_on" || action === "night_off" || action === "reset" ? action : "status";
      return controlDisplayOnPc(a, percent !== undefined ? Number(percent) : undefined, output ? String(output) : undefined);
    },
  },
  {
    def: {
      name: "desktop_processes",
      description: "Podgląd procesów CPU/RAM na komputerze (list) oraz bezpieczne zamykanie niekrytycznego procesu użytkownika (kill, z ochroną sesji LXQt i Antigravity).",
      input_schema: obj({
        action: { type: "string", enum: ["list", "kill"], description: "list lub kill" },
        query: str("Opcjonalny filtr nazwy procesu"),
        sortBy: { type: "string", enum: ["cpu", "mem"], description: "Sortowanie listy" },
        limit: num("Liczba procesów (domyślnie 20)"),
        pid: num("PID procesu do zamknięcia (tylko dla kill)"),
      }, ["action"]),
    },
    run: async ({ action, query, sortBy, limit, pid }) =>
      manageProcessesOnPc(action === "kill" ? "kill" : "list", {
        query: query ? String(query) : undefined,
        sortBy: sortBy === "mem" ? "mem" : "cpu",
        limit: limit ? Number(limit) : undefined,
        pid: pid !== undefined ? Number(pid) : undefined,
      }),
  },
  {
    def: {
      name: "desktop_network",
      description: "Sprawdź stan sieci komputera: interfejsy IP, aktywne Wi-Fi (SSID, sygnał %, szybkość), bramę domyślną oraz opóźnienie ping 1.1.1.1.",
      input_schema: obj({}),
    },
    run: async () => getNetworkStatusOnPc(),
  },
  {
    def: {
      name: "desktop_ocr",
      description: "Odczytaj tekst widoczny aktualnie na ekranie komputera całkowicie offline (scrot + tesseract pol+eng).",
      input_schema: obj({
        lang: str("Język OCR tesseract (domyślnie 'pol+eng')"),
      }),
    },
    run: async ({ lang }) => screenOcrOnPc(lang ? String(lang) : "pol+eng"),
  },
  {
    def: {
      name: "desktop_command",
      description: "Wykonaj bezpieczne polecenie powłoki bash w katalogu domowym $HOME użytkownika (działa nawet bez tmux; blokuje sudo, destrukcję i sekrety).",
      input_schema: obj({
        command: str("Polecenie do wykonania"),
        cwd: str("Opcjonalny katalog roboczy w $HOME"),
        timeoutMs: num("Limit czasu w ms (1000–15000)"),
      }, ["command"]),
    },
    run: async ({ command, cwd, timeoutMs }) =>
      runSafeCommandOnPc(String(command || ""), cwd ? String(cwd) : undefined, timeoutMs ? Number(timeoutMs) : undefined),
  },
  {
    def: {
      name: "desktop_doc_read",
      description: "Odczytaj treść lokalnego dokumentu biurowego lub PDF w $HOME (.pdf przez pdftotext, .docx, arkusze .xlsx jako tabela, .csv, .txt, .md, .json). Bezpiecznie ograniczone do $HOME.",
      input_schema: obj({
        path: str("Ścieżka do pliku dokumentu w $HOME"),
        sheet: str("Opcjonalna nazwa arkusza dla plików .xlsx"),
        maxChars: num("Limit znaków treści (domyślnie 16000)"),
        maxRows: num("Maksymalna liczba wierszy z .xlsx (domyślnie 120)"),
      }, ["path"]),
    },
    run: async ({ path, sheet, maxChars, maxRows }) =>
      readLocalDocOnPc({
        path: String(path || ""),
        sheet: sheet ? String(sheet) : undefined,
        maxChars: maxChars ? Number(maxChars) : undefined,
        maxRows: maxRows ? Number(maxRows) : undefined,
      }),
  },
  {
    def: {
      name: "desktop_doc_convert",
      description: "Przekonwertuj lokalny dokument (.docx/.xlsx/.pptx/.odt → .pdf przez LibreOffice) albo skompresuj/połącz pliki PDF (Ghostscript: outputFormat='pdf_compress' lub 'pdf_merge').",
      input_schema: obj({
        inputPath: str("Ścieżka pliku źródłowego w $HOME (dla pojedynczego pliku)"),
        inputPaths: { type: "array", items: { type: "string" }, description: "Lista plików PDF w $HOME do połączenia (dla pdf_merge)" },
        outputFormat: { type: "string", enum: ["pdf", "docx", "xlsx", "txt", "html", "pdf_compress", "pdf_merge"], description: "Format wynikowy lub akcja PDF" },
        outputDir: str("Opcjonalny katalog docelowy w $HOME"),
        outputPath: str("Opcjonalna pełna ścieżka docelowa w $HOME"),
        pdfQuality: { type: "string", enum: ["screen", "ebook", "printer", "prepress"], description: "Jakość kompresji PDF (domyślnie ebook)" },
      }),
    },
    run: async ({ inputPath, inputPaths, outputFormat, outputDir, outputPath, pdfQuality }) =>
      convertLocalDocOnPc({
        inputPath: inputPath ? String(inputPath) : undefined,
        inputPaths: Array.isArray(inputPaths) ? inputPaths.map(String) : undefined,
        outputFormat: outputFormat ? String(outputFormat) : "pdf",
        outputDir: outputDir ? String(outputDir) : undefined,
        outputPath: outputPath ? String(outputPath) : undefined,
        pdfQuality:
          pdfQuality === "screen" || pdfQuality === "ebook" || pdfQuality === "printer" || pdfQuality === "prepress"
            ? pdfQuality
            : undefined,
      }),
  },
  {
    def: {
      name: "desktop_media_convert",
      description: "Przetwarzaj lokalne obrazy i multimedia w $HOME całkowicie offline (ImageMagick: resize/compress/convert_image; FFmpeg: extract_audio/trim/convert_media).",
      input_schema: obj({
        inputPath: str("Ścieżka do obrazu/wideo/audio w $HOME"),
        action: { type: "string", enum: ["resize", "compress", "convert_image", "extract_audio", "trim", "convert_media"], description: "Rodzaj operacji" },
        outputPath: str("Opcjonalna ścieżka docelowa w $HOME"),
        width: num("Docelowa szerokość w px (dla resize)"),
        quality: num("Jakość JPEG/WebP 10–100"),
        format: str("Docelowe rozszerzenie (np. webp, jpg, png, mp3, mp4)"),
        startSec: num("Początek przycięcia w sekundach (dla trim)"),
        durationSec: num("Czas trwania w sekundach (dla trim)"),
      }, ["inputPath", "action"]),
    },
    run: async ({ inputPath, action, outputPath, width, quality, format, startSec, durationSec }) =>
      convertLocalMediaOnPc({
        inputPath: String(inputPath || ""),
        action:
          action === "compress" ||
          action === "convert_image" ||
          action === "extract_audio" ||
          action === "trim" ||
          action === "convert_media"
            ? action
            : "resize",
        outputPath: outputPath ? String(outputPath) : undefined,
        width: width !== undefined ? Number(width) : undefined,
        quality: quality !== undefined ? Number(quality) : undefined,
        format: format ? String(format) : undefined,
        startSec: startSec !== undefined ? Number(startSec) : undefined,
        durationSec: durationSec !== undefined ? Number(durationSec) : undefined,
      }),
  },
  {
    def: {
      name: "workstation_profile",
      description: "Sprawdź profil sprzętowy tego komputera (CPU, RAM, dysk, dostępne lokalne narzędzia CLI, modele Ollama) i uzyskaj rekomendacje dopasowane do tej stacji roboczej.",
      input_schema: obj({}),
    },
    run: async () => getWorkstationProfileOnPc(),
  },
  {
    def: {
      name: "task_status",
      description: "Sprawdź stan aktywnych i wstrzymanych wieloetapowych zadań autonomicznych JARVIS 7.0 (na jakim etapie jest zadanie, ile kroków ukończono, jaki model/GPU działa).",
      input_schema: obj({
        taskId: str("Opcjonalne ID konkretnego zadania"),
      }),
    },
    run: async ({ taskId }) => {
      const target = taskId ? getAutonomousTask(String(taskId)) : listAutonomousTasks()[0];
      if (!target) {
        return "Brak aktywnych ani niedawnych wieloetapowych zadań w kolejce.";
      }
      return describeTaskForVoice(target);
    },
  },
  {
    def: {
      name: "task_control",
      description: "Zarządzaj trwałym zadaniem autonomicznym: uruchom w tle (start), wstrzymaj na granicy kroku z checkpointem (pause), wznów z opcjonalną poprawką (resume) lub anuluj (cancel).",
      input_schema: obj({
        action: { type: "string", enum: ["start", "pause", "resume", "cancel"], description: "Operacja na zadaniu" },
        goal: str("Treść zadania (wymagane dla action=start)"),
        taskId: str("Opcjonalne ID zadania (dla pause/resume/cancel; brak = najnowsze pasujące)"),
        amendment: str("Opcjonalna zmiana lub wskazówka dodawana przy wznowieniu (resume)"),
      }, ["action"]),
    },
    run: async ({ action, goal, taskId, amendment }) => {
      const a = String(action || "").toLowerCase();
      if (a === "start") {
        const cleanGoal = String(goal || "").trim();
        if (!cleanGoal) return "Podaj opis zadania (parametr goal), aby uruchomić je w tle.";
        const rec = startAutonomousTask(cleanGoal, { origin: "tool" });
        return `Uruchomiono zadanie w tle [${rec.id}]: „${rec.goal}”.`;
      }
      const all = listAutonomousTasks();
      const target = taskId
        ? getAutonomousTask(String(taskId))
        : a === "resume"
          ? all.find((x) => x.status === "PAUSED") || all[0]
          : all[0];
      if (!target) return "Nie znaleziono zadania pasującego do żądanej operacji.";
      if (a === "pause") {
        const ok = pauseAutonomousTask(target.id);
        return ok
          ? `Wstrzymano zadanie [${target.id}] „${target.goal}” na najbliższej granicy kroku.`
          : `Nie udało się wstrzymać zadania [${target.id}] (status: ${target.status}).`;
      }
      if (a === "resume") {
        const res = resumeAutonomousTask(target.id, {
          amendment: amendment ? String(amendment) : undefined,
        });
        return res
          ? `Wznowiono zadanie [${res.id}] „${res.goal}”${amendment ? ` ze zmianą: „${String(amendment)}”` : ""}.`
          : `Nie można wznowić zadania [${target.id}].`;
      }
      if (a === "cancel") {
        const ok = cancelAutonomousTask(target.id);
        return ok ? `Anulowano zadanie [${target.id}] „${target.goal}”.` : "Nie znaleziono zadania do anulowania.";
      }
      return `Nieznana akcja „${a}”. Użyj: start, pause, resume lub cancel.`;
    },
  },
  {
    def: {
      name: "security_status",
      description: "Sprawdź rzeczywisty stan bezpieczeństwa stacji roboczej: backend szyfrowania Electron safeStorage (keyring vs basic_text), jądro Linux i flagę mitigations=off.",
      input_schema: obj({}),
    },
    run: async () => getSecurityStatusOnPc(),
  },
  // === ImPULS Finanse | Akademia — Centrum Zarządzania A–Z ===
  {
    def: {
      name: "impuls_status",
      description: "Sprawdź na żywo stan platformy ImPULS Finanse | Akademia (Oracle Cloud /api/health, DB SQLite WAL, ważność certyfikatu TLS, 14 produktów, stripeOnlineReady, katalog, CRM i zamówienia).",
      input_schema: obj({
        checkAllProducts: { type: "boolean", description: "true = sprawdź dodatkowo dostępność wszystkich 14 stron produktów i próbek IP/00" },
      }),
    },
    run: async ({ checkAllProducts }) => {
      const { loadImpulsState, runImpulsGuardianPatrol } = await import("./impulsManager");
      const s = loadImpulsState();
      const rep = await runImpulsGuardianPatrol({ createTasks: false, checkAllProducts: checkAllProducts !== false });
      return [
        rep.summary,
        `Katalog: ${s.products.length} produktów (IP/01–IP/17) · CRM: ${s.clients.length} klientów · Zamówienia: ${s.orders.length} · AdBot: ${s.adbotLiveUnlockApprovedByOwner ? "odblokowany" : "PAUSED / LOCAL_ONLY"}.`,
        rep.alerts.length ? `Alerty (${rep.alerts.length}):\n- ${rep.alerts.join("\n- ")}` : "Brak alertów krytycznych.",
      ].join("\n");
    },
  },
  {
    def: {
      name: "impuls_catalog_manage",
      description: "Przeglądaj lub edytuj rekordy 14 produktów ImPULS Akademia (zmiana nazwy, ceny netto z automatycznym 23% VAT, widoczności, odznaki lub paczki Skarbca ZIP).",
      input_schema: obj({
        action: { type: "string", enum: ["list", "update"], description: "list albo update" },
        codeOrSlug: str("Kod np. 'IP/01', 'IP/14' lub slug np. 'p01', 'horeca-development-pro' (dla update)"),
        title: str("Nowa nazwa produktu"),
        priceNetPln: num("Nowa cena netto w PLN"),
        badge: str("Nowa odznaka np. 'Bestseller'"),
        vaultArchiveName: str("Nazwa pliku ZIP w Skarbcu"),
        active: { type: "boolean", description: "Czy produkt widoczny w ofercie" },
      }, ["action"]),
    },
    run: async ({ action, codeOrSlug, title, priceNetPln, badge, vaultArchiveName, active }) => {
      const { updateImpulsProduct, loadImpulsState } = await import("./impulsManager");
      if (action === "update") {
        const res = updateImpulsProduct(String(codeOrSlug || ""), {
          ...(title !== undefined ? { title: String(title) } : {}),
          ...(priceNetPln !== undefined ? { priceNetPln: Number(priceNetPln) } : {}),
          ...(badge !== undefined ? { badge: String(badge) } : {}),
          ...(vaultArchiveName !== undefined ? { vaultArchiveName: String(vaultArchiveName) } : {}),
          ...(active !== undefined ? { active: Boolean(active) } : {}),
        });
        if (!res.ok) return `[FAILED] ${res.error}`;
        return `[SUCCESS] Zaktualizowano ${res.product?.code}: "${res.product?.title}" — ${res.product?.priceNetPln.toFixed(2)} zł netto (${res.product?.priceGrossPln.toFixed(2)} zł brutto, Skarbiec: ${res.product?.vaultArchiveName}).`;
      }
      const s = loadImpulsState();
      return s.products
        .map((p) => `${p.code} (${p.slug}): ${p.priceNetPln} zł netto / ${p.priceGrossPln.toFixed(2)} zł brutto [${p.track}]${p.active ? "" : " [UKRYTY]"} — ${p.title}`)
        .join("\n");
    },
  },
  {
    def: {
      name: "impuls_crm_manage",
      description: "Zarządzaj 7-etapowym CRM klientów ImPULS Akademia: listuj, dodaj/zaktualizuj klienta z walidacją NIP KSeF, zmień etap lejka lub zsynchronizuj dwukierunkowo z głównym CRM JARVIS.",
      input_schema: obj({
        action: { type: "string", enum: ["list", "upsert", "move_stage", "sync_jarvis"], description: "Operacja CRM" },
        id: str("ID lub nazwa klienta (dla move_stage / upsert)"),
        companyOrName: str("Nazwa firmy lub imię klienta"),
        email: str("E-mail klienta"),
        phone: str("Telefon klienta"),
        nip: str("NIP firmy (dla faktury B2B KSeF)"),
        stage: { type: "string", enum: ["new_brief", "qualification", "offer_sent", "awaiting_payment", "fulfillment", "won_upsell", "archived"], description: "Etap 1–7 CRM" },
        interestedCode: str("Kod pakietu np. 'IP/14'"),
        note: str("Notatka ze spotkania / briefu"),
      }, ["action"]),
    },
    run: async ({ action, id, companyOrName, email, phone, nip, stage, interestedCode, note }) => {
      const { syncImpulsCrmWithJarvis, moveImpulsClientStage, upsertImpulsClient, loadImpulsState } = await import("./impulsManager");
      if (action === "sync_jarvis") {
        const r = syncImpulsCrmWithJarvis();
        return `[SUCCESS] Synchronizacja CRM ImPULS ↔ JARVIS: do JARVIS +${r.pushedToJarvis}, z JARVIS +${r.pulledToImpuls} (łącznie ${r.totalImpulsClients} klientów).`;
      }
      if (action === "move_stage") {
        const r = moveImpulsClientStage(String(id || companyOrName || ""), String(stage || "qualification") as ImpulsCrmStage);
        return r.ok ? `[SUCCESS] Klient ${r.client?.companyOrName} przeniesiony na etap ${r.client?.stage}.` : `[FAILED] ${r.error}`;
      }
      if (action === "upsert") {
        const r = upsertImpulsClient({
          id: id ? String(id) : undefined,
          companyOrName: String(companyOrName || ""),
          email: email ? String(email) : undefined,
          phone: phone ? String(phone) : undefined,
          nip: nip ? String(nip) : undefined,
          stage: stage ? (String(stage) as ImpulsCrmStage) : undefined,
          interestedCode: interestedCode ? String(interestedCode) : undefined,
          note: note ? String(note) : undefined,
        });
        if (!r.ok) return `[FAILED] ${r.error}`;
        return `[SUCCESS] Zapisano klienta ${r.client?.companyOrName} (${r.client?.customerMode}, etap ${r.client?.stage}, ${r.client?.interestedCode}).${r.nipCheck ? ` Walidacja NIP: ${r.nipCheck.reason}` : ""}`;
      }
      const s = loadImpulsState();
      if (!s.clients.length) return "Brak klientów w lokalnym CRM ImPULS.";
      return s.clients.map((c) => `${c.companyOrName} [${c.stage}] · ${c.interestedCode} · ${c.dealValueNetPln} zł netto (${c.email || c.phone || "brak kontaktu"})`).join("\n");
    },
  },
  {
    def: {
      name: "impuls_payments_manage",
      description: "Zarządzaj zamówieniami i płatnościami ImPULS Akademia: listuj zamówienia, utwórz nowe z kluczem dostępu /zamowienie/..., oznacz przelew jako opłacony lub wygeneruj przypomnienie.",
      input_schema: obj({
        action: { type: "string", enum: ["list", "create", "mark_paid", "set_status"], description: "Operacja na zamówieniu" },
        orderNumber: str("Numer zamówienia np. IMP-2026-0001"),
        buyerName: str("Nazwa nabywcy (dla create)"),
        buyerEmail: str("E-mail nabywcy (dla create)"),
        nip: str("NIP nabywcy (opcjonalnie dla KSeF)"),
        productCodes: { type: "array", items: { type: "string" }, description: "Kody produktów np. ['IP/14']" },
        paymentStatus: { type: "string", enum: ["paid", "pending_transfer", "pending_online", "overdue", "refunded"], description: "Docelowy status płatności" },
      }, ["action"]),
    },
    run: async ({ action, orderNumber, buyerName, buyerEmail, nip, productCodes, paymentStatus }) => {
      const { createImpulsOrder, setImpulsOrderPaymentStatus, loadImpulsState } = await import("./impulsManager");
      if (action === "create") {
        const codes = Array.isArray(productCodes) && productCodes.length ? productCodes.map(String) : ["IP/01"];
        const r = createImpulsOrder({
          orderNumber: orderNumber ? String(orderNumber) : undefined,
          buyerName: String(buyerName || ""),
          buyerEmail: String(buyerEmail || ""),
          nip: nip ? String(nip) : undefined,
          productCodes: codes,
          paymentStatus: (paymentStatus as ImpulsPaymentStatus) || "pending_transfer",
        });
        if (!r.ok) return `[FAILED] ${r.error}`;
        return `[SUCCESS] Zamówienie ${r.order?.orderNumber} (${r.order?.amountGrossPln.toFixed(2)} zł brutto). Link Skarbca: ${r.accessUrl}`;
      }
      if (action === "mark_paid" || action === "set_status") {
        const targetStatus: ImpulsPaymentStatus = action === "mark_paid" ? "paid" : ((paymentStatus as ImpulsPaymentStatus) || "paid");
        const r = setImpulsOrderPaymentStatus(String(orderNumber || ""), targetStatus);
        if (!r.ok) return `[FAILED] ${r.error}`;
        return `[SUCCESS] Zamówienie ${r.order?.orderNumber}: status ${r.order?.paymentStatus}, KSeF: ${r.order?.ksefStatus}. Link: ${r.accessUrl}`;
      }
      const s = loadImpulsState();
      if (!s.orders.length) return "Brak lokalnych zamówień ImPULS.";
      return s.orders.map((o) => `${o.orderNumber} · ${o.buyerName} · ${o.amountGrossPln.toFixed(2)} zł brutto · ${o.paymentStatus} · KSeF: ${o.ksefStatus}`).join("\n");
    },
  },
  {
    def: {
      name: "impuls_adbot_control",
      description: "Zarządzaj kampaniami AdBot 4.0 dla ImPULS Akademia z twardą ochroną polityki PAUSED / LOCAL_ONLY (blokuje uruchomienie płatnych reklam LIVE bez potwierdzenia właściciela).",
      input_schema: obj({
        action: { type: "string", enum: ["list", "create", "update", "set_status", "lock_paused_policy"], description: "Operacja AdBot 4.0" },
        campaignId: str("ID kampanii"),
        name: str("Nazwa kampanii"),
        platform: { type: "string", enum: ["Google Ads", "Meta Ads", "LinkedIn"], description: "Platforma reklamowa" },
        targetCode: str("Docelowy kod produktu np. IP/14"),
        headline: str("Nagłówek reklamy"),
        primaryText: str("Treść reklamy"),
        dailyBudgetPln: num("Budżet dzienny PLN"),
        status: { type: "string", enum: ["PAUSED", "LOCAL_DRAFT", "ACTIVE_LIVE"], description: "Status kampanii" },
      }, ["action"]),
    },
    run: async (input) => {
      const { controlImpulsAdbot } = await import("./impulsManager");
      const a = String(input?.action || "list") as "list" | "create" | "update" | "set_status" | "lock_paused_policy";
      const res = controlImpulsAdbot({
        action: a,
        campaignId: input?.campaignId ? String(input.campaignId) : undefined,
        name: input?.name ? String(input.name) : undefined,
        platform: input?.platform as "Google Ads" | "Meta Ads" | "LinkedIn" | undefined,
        targetCode: input?.targetCode ? String(input.targetCode) : undefined,
        headline: input?.headline ? String(input.headline) : undefined,
        primaryText: input?.primaryText ? String(input.primaryText) : undefined,
        dailyBudgetPln: input?.dailyBudgetPln !== undefined ? Number(input.dailyBudgetPln) : undefined,
        status: input?.status as "PAUSED" | "LOCAL_DRAFT" | "ACTIVE_LIVE" | undefined,
      });
      const warn = res.warnings?.length ? `\nOstrzeżenia zgodności: ${res.warnings.join(" | ")}` : "";
      const list = res.campaigns.map((c) => `- [${c.id}] ${c.name} (${c.platform}, ${c.targetCode}): ${c.status}/${c.policyMode}, budżet ${c.dailyBudgetPln} zł/d`).join("\n");
      return `${res.ok ? "[SUCCESS]" : "[PERMISSION_REQUIRED]"} ${res.message}${warn}\n${list}`;
    },
  },
  {
    def: {
      name: "impuls_share_link",
      description: "Wygeneruj link polecający z parametrami UTM, gotową wiadomością (e-mail/SMS/WhatsApp/LinkedIn) oraz kodem QR dla strony ImPULS, zamówienia lub dowolnego z 14 produktów.",
      input_schema: obj({
        target: str("Cel: 'home', 'zamowienie', 'baza-wiedzy', 'sample-cashflow', 'sample-msp' lub kod np. 'IP/01', 'IP/14', 'IP/17'"),
        utmSource: str("Źródło UTM np. 'linkedin'"),
        utmMedium: str("Medium UTM np. 'post'"),
        utmCampaign: str("Kampania UTM np. 'edycja-2027'"),
        channel: { type: "string", enum: ["email", "sms", "whatsapp", "linkedin"], description: "Format wiadomości" },
      }, ["target"]),
    },
    run: async ({ target, utmSource, utmMedium, utmCampaign, channel }) => {
      const { buildImpulsSharePackage } = await import("./impulsManager");
      const pkg = await buildImpulsSharePackage({
        target: String(target || "home"),
        utmSource: utmSource ? String(utmSource) : undefined,
        utmMedium: utmMedium ? String(utmMedium) : undefined,
        utmCampaign: utmCampaign ? String(utmCampaign) : undefined,
        channel: (channel as "email" | "sms" | "whatsapp" | "linkedin") || "email",
        includeQr: true,
      });
      return `[SUCCESS] ${pkg.title}\nURL: ${pkg.url}\nKod QR PNG DataURL wygenerowany (${pkg.qrDataUrl ? "tak" : "nie"}).\n\nGotowa wiadomość:\n${pkg.messageText}`;
    },
  },
  {
    def: {
      name: "impuls_guardian_run",
      description: "Uruchom autonomiczny patrol ImPULS Akademia: sprawdź dostępność /api/health, TLS, wszystkich 14 produktów, płatności > 48h, zaległe follow-upy CRM i utwórz zadania na dziś w JARVIS.",
      input_schema: obj({
        createTasks: { type: "boolean", description: "true = automatycznie dodaj zadania do listy zadań JARVIS dla wykrytych zaległości" },
      }),
    },
    run: async ({ createTasks }) => {
      const { runImpulsGuardianPatrol } = await import("./impulsManager");
      const rep = await runImpulsGuardianPatrol({ createTasks: createTasks !== false, checkAllProducts: true });
      return `${rep.ok ? "[SUCCESS]" : "[DEGRADED]"} ${rep.summary}\nUtworzonych zadań: ${rep.tasksCreated}${rep.alerts.length ? `\nAlerty:\n- ${rep.alerts.join("\n- ")}` : ""}`;
    },
  },
  {
    def: {
      name: "agent_team_run",
      description: "Uruchom wieloagentowy zespół DAG (10 ról JARVIS 7.0) dla złożonego zadania wraz z szacowaniem Cost Guard.",
      input_schema: obj(
        { goal: { type: "string", description: "Cel dla zespołu agentów" } },
        ["goal"],
      ),
    },
    run: async ({ goal }) => {
      const { executeAgentTeamDag } = await import("./agentTeams");
      const res = await executeAgentTeamDag(String(goal || ""));
      return `[${res.status}] ${res.finalReport || res.goal}`;
    },
  },
  {
    def: {
      name: "agent_team_status",
      description: "Sprawdź status ról agentów oraz ostatnie przebiegi DAG zespołu JARVIS.",
      input_schema: obj({ role: { type: "string", description: "Opcjonalne ID roli (np. DEVELOPER, RESEARCHER)" } }),
    },
    run: async ({ role }) => {
      const { AGENT_ROLES, listAgentTeamRuns } = await import("./agentTeams");
      const runs = listAgentTeamRuns();
      const latest = runs[0];
      const roleKey = String(role || "").toUpperCase();
      if (roleKey && roleKey in AGENT_ROLES) {
        const spec = AGENT_ROLES[roleKey as keyof typeof AGENT_ROLES];
        const lastNode = latest?.nodes.find((n) => n.role === spec.id);
        return `${spec.namePl} (profil ${spec.profile}): ${lastNode ? `${lastNode.status} — ${lastNode.title}` : "IDLE, gotowy"}.`;
      }
      return latest
        ? `Ostatni DAG: ${latest.goal} · ${latest.status} (${latest.nodes.filter((n) => n.status === "COMPLETED").length}/${latest.nodes.length} kroków).`
        : "Brak aktywnych przebiegów zespołu agentów. Wszystkie 10 ról jest gotowych.";
    },
  },
  {
    def: {
      name: "skills_manager",
      description: "Przeglądaj, buduj (Skill Builder) lub wykonuj umiejętności z 13 domen oraz MCP.",
      input_schema: obj({
        action: { type: "string", description: "list | build | run" },
        skillId: { type: "string" },
        name: { type: "string" },
        domain: { type: "string" },
        description: { type: "string" },
      }),
    },
    run: async ({ action, skillId, name, domain, description }) => {
      const { buildSkillPackage, executeSkill, listSkills } = await import("./skillsManager");
      const act = String(action || "list");
      if (act === "build") {
        const res = buildSkillPackage({
          id: String(skillId || name || "custom-skill"),
          name: String(name || "Nowy Skill"),
          domain: (String(domain || "automation") as "automation"),
          description: String(description || "Umiejętność utworzona głosowo/czatem"),
        });
        return res.ok ? `Utworzono Skill ${res.manifest?.id} (hardwareVerified=${res.manifest?.hardwareVerified}).` : `Błąd: ${res.error}`;
      }
      if (act === "run" && skillId) {
        const out = await executeSkill(String(skillId), { ctx: { origin: "chat" } });
        return `[${out.status}] ${out.message}`;
      }
      const all = listSkills();
      return `Zainstalowane Skille (${all.length}): ${all.map((s) => `${s.manifest.id}[${s.manifest.domain}]`).join(", ")}`;
    },
  },
  {
    def: {
      name: "browser_operator",
      description: "Steruj izolowaną przeglądarką Playwright (karty, Accessibility Tree, ekstrakcja tabel, zrzut).",
      input_schema: obj({
        action: { type: "string", description: "openTab | listTabs | getAccessibilityTree | extractTables | captureScreenshot" },
        url: { type: "string" },
        tabId: { type: "string" },
      }),
    },
    run: async ({ action, url, tabId }) => {
      const { runDesktopBrowserOp, validateBrowserTargetUrl } = await import("./browserOperator");
      const act = String(action || "listTabs");
      if ((act === "openTab" || act === "navigateTab") && url) {
        const v = validateBrowserTargetUrl(String(url));
        if (!v.ok) return v.reason || "Nieprawidłowy URL";
      }
      const res = await runDesktopBrowserOp({ action: act, url, tabId });
      return JSON.stringify(res).slice(0, 3000);
    },
  },
  {
    def: {
      name: "electronic_lab",
      description: "Analizuj elementy PCB, wyszukuj datasheety, przeglądaj magazyn lub licz układ PWM z BOM/KiCad (blokada 230V AC).",
      input_schema: obj({
        action: { type: "string", description: "vision | datasheet | inventory | design" },
        query: { type: "string" },
        voltageV: { type: "number" },
        currentA: { type: "number" },
      }),
    },
    run: async ({ action, query, voltageV, currentA }) => {
      const { designCircuit, listInventory, recognizeElectronicComponent, searchDatasheets } = await import("./electronicLab");
      const act = String(action || "inventory");
      if (act === "vision") return JSON.stringify(recognizeElectronicComponent({ markingText: String(query || "") }));
      if (act === "datasheet") return JSON.stringify(searchDatasheets(String(query || "")));
      if (act === "design") {
        const res = designCircuit({
          title: String(query || "Regulator PWM 12V"),
          inputVoltageV: Number(voltageV) || 12,
          loadCurrentA: Number(currentA) || 5,
          description: String(query || ""),
        });
        return res.ok ? `${res.topology}: strata MOSFET ${res.calculations?.totalMosfetLossW} W, BOM ${res.bom?.length} poz.` : res.message;
      }
      return JSON.stringify(listInventory("all", String(query || "")));
    },
  },
  {
    def: {
      name: "iot_hub",
      description: "Czytaj telemetrię warsztatu lub steruj urządzeniami IoT z wymogiem Closed-Loop STATE ACK i oznaczeniem SIMULATED.",
      input_schema: obj({
        action: { type: "string", description: "status | simulate | command" },
        deviceId: { type: "string" },
        stateKey: { type: "string" },
        value: { type: "string" },
      }),
    },
    run: async ({ action, deviceId, stateKey, value }) => {
      const { dispatchIotCommand, enableWorkshopSimulator, listIotDevices } = await import("./iotHub");
      const act = String(action || "status");
      if (act === "simulate") return JSON.stringify(enableWorkshopSimulator());
      if (act === "command" && deviceId && stateKey) {
        const parsedVal = value === "true" ? true : value === "false" ? false : String(value || "");
        const out = await dispatchIotCommand(String(deviceId), String(stateKey), parsedVal, { ctx: { origin: "voice" } });
        return out.message;
      }
      const devs = listIotDevices();
      return devs.length ? JSON.stringify(devs) : "Brak podłączonych urządzeń IoT (użyj symulatora SIMULATED).";
    },
  },
  {
    def: {
      name: "printer_3d",
      description: "Analizuj pliki .gcode dla Anycubic Chiron lub wyślij komendę G-code (wymaga zgody użytkownika przy ruchu i grzaniu).",
      input_schema: obj({
        action: { type: "string", description: "analyze | command" },
        gcode: { type: "string" },
        material: { type: "string" },
      }),
    },
    run: async ({ action, gcode, material }) => {
      const { analyzeGcode, sendPrinterGcodeCommand } = await import("./printer3dManager");
      if (String(action || "analyze") === "command") {
        const res = await sendPrinterGcodeCommand(String(gcode || ""), { origin: "voice" });
        return res.message;
      }
      const rep = analyzeGcode(String(gcode || ""), (String(material || "PLA") as "PLA"));
      return `Warstwy: ${rep.layerCount}, filament: ${rep.filamentMm} mm (${rep.filamentGrams} g), czas ~${rep.estimatedMinutes} min, ostrzeżenia: ${rep.riskWarnings.length}`;
    },
  },
  {
    def: {
      name: "impuls_bi_report",
      description: "Uruchom analitykę Business Intelligence ImPULS (7 ról: SEO, Market, Content, Sales, CRM, Campaign, Business) lub wygeneruj 30-dniowy plan Marketing Autopilot (PENDING_USER_APPROVAL).",
      input_schema: obj({
        action: { type: "string", description: "role | autopilot" },
        roleId: { type: "string", description: "SEO_MANAGER | MARKET_RESEARCHER | CONTENT_CREATOR | SALES_ASSISTANT | CRM_MANAGER | CAMPAIGN_ANALYST | BUSINESS_ANALYST" },
        goal: { type: "string" },
      }),
    },
    run: async ({ action, roleId, goal }) => {
      const { IMPULS_BI_ROLES, generateImpuls30DayAutopilot, runImpulsBiRole } = await import("./impulsIntelligence");
      if (String(action || "role") === "autopilot") {
        const plan = generateImpuls30DayAutopilot(goal ? String(goal) : undefined);
        return JSON.stringify(plan, null, 2);
      }
      const rid = String(roleId || "BUSINESS_ANALYST").toUpperCase() as ImpulsBiRoleId;
      const valid = IMPULS_BI_ROLES.some((r) => r.id === rid) ? rid : "BUSINESS_ANALYST";
      const report = runImpulsBiRole(valid);
      return `${report.title}: ${report.summary}\n${report.findings.join("\n")}`;
    },
  },
  {
    def: {
      name: "self_add_capability",
      description:
        "Samorozwój JARVIS-a na prośbę użytkownika: utwórz, przetestuj, wyświetl lub usuń nową dynamiczną funkcję/kalkulator/workflow i zapisz ją na stałe.",
      input_schema: obj({
        action: { type: "string", description: "create | list | test | remove" },
        name: { type: "string", description: "Czytelna nazwa funkcji (np. Kalkulator rezystora LED)" },
        description: { type: "string", description: "Opis co funkcja robi" },
        domain: { type: "string", description: "automation | coding | electronics | business | research" },
        formulaExpr: { type: "string", description: "Opcjonalna formuła matematyczna bez eval np. (u - 2) / i" },
        templateOutput: { type: "string", description: "Opcjonalny szablon odpowiedzi z {{query}}" },
        toolName: { type: "string", description: "Nazwa narzędzia przy test/remove" },
      }),
    },
    run: async ({ action, name, description, domain, formulaExpr, templateOutput, toolName }) => {
      const {
        createAndInstallDynamicCapability,
        listDynamicCapabilities,
        removeDynamicCapability,
        testDynamicCapability,
      } = await import("./selfCapabilityBuilder");
      const act = String(action || "create").toLowerCase();
      if (act === "list") {
        const list = listDynamicCapabilities();
        if (!list.length) return "Brak własnych funkcji dynamicznych dodanych przez użytkownika.";
        return `Dodane funkcje (${list.length}): ${list.map((c) => `${c.name} [${c.toolName}, ${c.mode}]`).join(" | ")}`;
      }
      if (act === "remove") {
        const res = removeDynamicCapability(String(toolName || name || ""), unregisterTool);
        return res.message;
      }
      if (act === "test") {
        const res = testDynamicCapability(String(toolName || name || ""), { query: "test", x: 10 });
        return res.output;
      }
      const res = createAndInstallDynamicCapability(
        {
          name: String(name || "Nowa Funkcja"),
          description: String(description || "Funkcja utworzona na prośbę właściciela"),
          domain: (String(domain || "automation") as "automation"),
          formulaExpr: formulaExpr ? String(formulaExpr) : undefined,
          templateOutput: templateOutput ? String(templateOutput) : undefined,
        },
        { registerFn: registerTool },
      );
      return res.ok && res.spec
        ? `Dodano i aktywowano nową funkcję „${res.spec.name}” (${res.spec.toolName}). Wynik próby: ${res.testOutput}`
        : `Nie udało się utworzyć funkcji: ${res.error}`;
    },
  },
  {
    def: {
      name: "sovereign_undo_last",
      description:
        "Sovereign Action Ledger (SHA-256): cofa ostatnią odwracalną akcję wykonaną przez JARVIS-a (`undo`) lub sprawdza integralność łańcucha hashów (`status`).",
      input_schema: obj({
        action: { type: "string", description: "undo | status" },
      }),
    },
    run: async ({ action }) => {
      const act = String(action || "undo").toLowerCase();
      if (act === "status") {
        const res = await invokeAction("system.actionLedgerStatus", {}, { origin: "chat" });
        const data = (res.result || {}) as { chain?: { valid?: boolean; checkedCount?: number; headHash?: string }; entries?: Array<{ seq: number; actionId: string; status: string; executionOrigin: string }> };
        const valid = data.chain?.valid !== false;
        const count = data.chain?.checkedCount || 0;
        const head = (data.chain?.headHash || "").slice(0, 12);
        return `Sovereign Action Ledger: łańcuch SHA-256 ${valid ? "SPÓJNY" : "NARUSZONY"} (${count} wpisów, head=${head}…).`;
      }
      const res = await invokeAction("system.undoLastAction", {}, { origin: "voice" });
      const data = (res.result || {}) as { ok?: boolean; message?: string };
      if (data.ok) {
        return data.message || res.message || "Cofnięto ostatnią akcję.";
      }
      // Fallback Time-Travel Autonomy: przywróć najnowszą migawkę pliku z RAM rollback staging.
      try {
        const rb = await desktop()?.rollbackRestoreLatest?.();
        if (rb && rb.ok && (rb.restoredPath || rb.snapshotId)) {
          return `⏪ Cofnięto ostatnią zmianę pliku: ${rb.restoredPath || "plik"} (migawka ${rb.snapshotId || "?"}).`;
        }
      } catch {
        /* ignore */
      }
      return data.message || res.message || "Brak akcji do cofnięcia.";
    },
  },
  {
    def: {
      name: "compiled_reflex_manager",
      description:
        "Kompilator Odruchów (Skill Compiler): zarządza automatycznie skompilowanymi procedurami (0 tokenów planowania). Akcje: list | compile_now | run | delete.",
      input_schema: obj({
        action: { type: "string", description: "list | compile_now | run | delete" },
        query: { type: "string", description: "ID lub nazwa odruchu (dla run/delete)" },
      }),
    },
    run: async ({ action, query }) => {
      const {
        compileEligibleProcedures,
        deleteCompiledReflex,
        formatCompiledReflexPlan,
        listCompiledReflexes,
      } = await import("./skillCompiler");
      const act = String(action || "list").toLowerCase();
      if (act === "compile_now") {
        const rep = compileEligibleProcedures(2);
        return `⚡ Kompilator Odruchów: skompilowano ${rep.newlyCompiled} nowych (łącznie aktywnych: ${rep.total}).`;
      }
      if (act === "run" && query) {
        return formatCompiledReflexPlan(String(query));
      }
      if (act === "delete" && query) {
        const ok = deleteCompiledReflex(String(query));
        return ok ? `🗑 Usunięto odruch pasujący do „${query}”.` : `Nie znaleziono odruchu „${query}”.`;
      }
      const list = listCompiledReflexes();
      if (!list.length) {
        return "Brak skompilowanych odruchów. Powtórz zweryfikowane zadanie 2 razy, aby JARVIS skompilował je w odruch 0 tokenów.";
      }
      return `⚡ Skompilowane odruchy (${list.length}):\n${list.map((r, i) => `${i + 1}. ${r.name} (${r.steps.length} kroków, użyć: ${r.uses}, uruchomień: ${r.runsCount})`).join("\n")}`;
    },
  },
  {
    def: {
      name: "assisted_login",
      description:
        "Asystowane logowanie i menadżer sesji serwisowych (Google, GitHub, ImPULS, Colab, własne panele). Otwiera stronę logowania i pilnuje 2FA bez zapisu haseł.",
      input_schema: obj({
        action: { type: "string", description: "start | confirm | list" },
        serviceOrUrl: { type: "string", description: "Nazwa serwisu lub adres URL (https://...)" },
      }),
    },
    run: async ({ action, serviceOrUrl }) => {
      const { confirmAssistedLoginSession, listLoginProfiles, startAssistedLogin } = await import("./assistedLogin");
      const act = String(action || "list").toLowerCase();
      if (act === "start" && serviceOrUrl) {
        const res = await startAssistedLogin(String(serviceOrUrl));
        return `[${res.status}] ${res.message}`;
      }
      if (act === "confirm" && serviceOrUrl) {
        const res = confirmAssistedLoginSession(String(serviceOrUrl));
        return res.message;
      }
      const profs = listLoginProfiles();
      return `Profile logowania (${profs.length}): ${profs.map((p) => `${p.service} [${p.sessionStatus}]`).join(" | ")}`;
    },
  },
  {
    def: {
      name: "owner_autonomy_control",
      description:
        "Sprawdź lub włącz pełną autonomię i zgody właściciela (UNRESTRICTED — zero zbędnych potwierdzeń, przy zachowaniu twardej ochrony haseł/2FA/112).",
      input_schema: obj({
        action: { type: "string", description: "status | unlock_all | set_profile" },
        profile: { type: "string", description: "STANDARD | OPERATOR | FULL | UNRESTRICTED" },
      }),
    },
    run: async ({ action, profile }) => {
      const act = String(action || "status").toLowerCase();
      if (act === "unlock_all") {
        const out = unlockFullOwnerAutonomy();
        return `Odblokowano pełną autonomię właściciela: profil=${out.autonomyProfile}, supervisor=${out.supervisorProfile}, zakres=${out.scopeGranted}. RiskGuard dla haseł/112/2FA pozostaje aktywny.`;
      }
      if (act === "set_profile" && profile) {
        const up = String(profile).toUpperCase() as AutonomyProfile;
        setAutonomyProfile(up);
        return `Ustawiono profil autonomii: ${getAutonomyProfile()}.`;
      }
      return `Profil autonomii: ${getAutonomyProfile()} · Pełny tryb właściciela: ${isUnrestrictedAutonomyActive() ? "TAK (UNRESTRICTED)" : "NIE"}.`;
    },
  },
  {
    def: {
      name: "companion_curiosity_hub",
      description:
        "Tryb przyjaciela i encyklopedii: ciekawostka dnia lub z wybranej dziedziny, wyszukiwanie ciekawostek, zagadka logiczna lub pełny opis możliwości JARVIS-a.",
      input_schema: obj({
        action: { type: "string", description: "daily | random | search | riddle | capabilities" },
        category: { type: "string", description: "kosmos | mozg | elektronika | historia | natura | finanse | kultura | zdrowie" },
        query: { type: "string", description: "Słowo kluczowe do wyszukania" },
      }),
    },
    run: async ({ action, category, query }) => {
      const {
        getCompanionCapabilitiesOverview,
        getCompanionRiddle,
        getDailyCuriosity,
        getRandomCuriosity,
        searchCuriosities,
      } = await import("./companionKnowledge");
      const act = String(action || "random").toLowerCase();
      if (act === "capabilities") return getCompanionCapabilitiesOverview();
      if (act === "riddle") {
        const r = getCompanionRiddle();
        return `Zagadka: ${r.question}\n(Podpowiedź: ${r.hint} | Rozwiązanie: ${r.answer})`;
      }
      if (act === "daily") {
        const c = getDailyCuriosity();
        return `[${c.category.toUpperCase()}] ${c.title}: ${c.fact} ${c.followUpQuestion}`;
      }
      if (act === "search" && query) {
        const hits = searchCuriosities(String(query), 3);
        if (!hits.length) return `Nie znaleziono ciekawostki dla „${query}”.`;
        return hits.map((c) => `• [${c.category}] ${c.title}: ${c.fact}`).join("\n");
      }
      const c = getRandomCuriosity(category as CuriosityCategory | undefined);
      return `[${c.category.toUpperCase()}] ${c.title}: ${c.fact} ${c.followUpQuestion}`;
    },
  },
  {
    def: {
      name: "pc_deep_radar",
      description:
        "Żywy radar komputera właściciela: skanuje zainstalowane aplikacje (.desktop, Flatpak, Snap, ~/.local/bin, ~/Applications), wykrywa nowo zainstalowane programy, ostatnie pakiety APT, projekty Git i pliki w MojeDane/Pulpit/Dokumenty/Pobrane (bez czytania sekretów .env/.ssh) oraz zapisane profile logowania.",
      input_schema: obj({
        query: { type: "string", description: "Opcjonalny filtr nazwy programu lub pliku" },
        force: { type: "boolean", description: "Czy wymusić świeże przeliczenie baseline (domyślnie false)" },
      }),
    },
    run: async ({ query, force }) => {
      const { refreshPcKnowledgeRadar, getCachedPcRadarScan } = await import("./pcKnowledgeRadar");
      const { listLoginProfiles } = await import("./assistedLogin");
      const scan = (await refreshPcKnowledgeRadar(Boolean(force))) || getCachedPcRadarScan();
      const logins = listLoginProfiles();
      if (!scan) {
        return `Radar aplikacji desktopowych wymaga uruchomienia w wersji Electron (Linux). Zapisane profile logowania (${logins.length}): ${logins.map((l) => `${l.service} [${l.sessionStatus}]`).join(", ")}.`;
      }
      const q = String(query || "").toLowerCase().trim();
      const filteredApps = q
        ? scan.apps.filter((a) => a.name.toLowerCase().includes(q) || a.englishName.toLowerCase().includes(q) || a.comment.toLowerCase().includes(q))
        : scan.apps;
      const lines = [
        `RADAR PC: ${scan.totalApps} aplikacji zainstalowanych.`,
        scan.newlyInstalledApps.length > 0
          ? `NOWO WYKRYTE (${scan.newlyInstalledApps.length}): ${scan.newlyInstalledApps.map((a) => a.name).join(", ")}`
          : "Nowo zainstalowane od ostatniego skanu: brak zmian.",
        `APLIKACJE${q ? ` (filtr: ${q})` : ""}: ${filteredApps.slice(0, 28).map((a) => a.name).join(", ")}${filteredApps.length > 28 ? ` (+${filteredApps.length - 28} więcej)` : ""}`,
        scan.recentPackages.length > 0
          ? `OSTATNIE PAKIETY APT: ${scan.recentPackages.slice(0, 8).map((p) => `${p.pkg} (${p.at})`).join(", ")}`
          : "",
        scan.workspace.gitRepos.length > 0
          ? `REPOZYTORIA GIT: ${scan.workspace.gitRepos.map((r) => r.name).join(", ")}`
          : "",
        `PROFILE LOGOWANIA (${logins.length}): ${logins.map((l) => `${l.service} [${l.sessionStatus}]`).join(", ")}`,
      ].filter(Boolean);
      return lines.join("\n");
    },
  },
  {
    def: {
      name: "reality_fork_run",
      description:
        "Pionierski Reality Fork Engine (Oracle): rozszczepia pomysł biznesowy, układ elektroniczny lub nową funkcję na 4 równoległe przyszłości (twarde liczby/fizyka, 1000 wirtualnych klientów Monte Carlo, Czarny Łabędź, prototyp HTML pod QR / autopoiesis).",
      input_schema: obj({
        hypothesis: { type: "string", description: "Pomysł, oferta z ceną lub układ do rozszczepienia" },
        domain: { type: "string", description: "business | engineering | autopoiesis (opcjonalne)" },
        targetPricePln: { type: "number", description: "Opcjonalna cena bazowa w PLN" },
        collapse: { type: "string", description: "Opcjonalny kolaps: qr_phone | autopoiesis_graft | save_memory" },
      }),
    },
    run: async ({ hypothesis, domain, targetPricePln, collapse }) => {
      const { runRealityFork, collapseRealityFork } = await import("./omni/realityForkEngine");
      const validDomain =
        domain === "engineering" || domain === "autopoiesis" || domain === "business"
          ? domain
          : undefined;
      const rep = await runRealityFork({
        hypothesis: String(hypothesis || "Kurs AI po 299 zł"),
        domain: validDomain,
        targetPricePln: typeof targetPricePln === "number" ? targetPricePln : undefined,
      });
      let collapseMsg = "";
      if (collapse === "qr_phone" || collapse === "autopoiesis_graft" || collapse === "save_memory") {
        const col = await collapseRealityFork(rep, collapse);
        collapseMsg = `\nKOLAPS (${collapse}): ${col.message}${col.url ? ` (${col.url})` : ""}`;
      }
      return [
        `REALITY FORK [${rep.domain.toUpperCase()}] (${rep.crowd.totalSimulated} prób, ${rep.totalMs} ms):`,
        ...rep.branches.map((b) => `• ${b.title}: ${b.summary}`),
        `ZWYCIĘSKA GAŁĄŹ D: ${rep.winningSummary}`,
        collapseMsg,
      ]
        .filter(Boolean)
        .join("\n");
    },
  },
  {
    def: {
      name: "cognitive_context_teleport",
      description:
        "Zamrażarka Stanu Umysłu: atomowo zamraża (`freeze`) lub odtwarza (`thaw`) kontekst projektu (ostatnia myśl, zadania, okna X11) albo pokazuje listę (`list`).",
      input_schema: obj({
        action: { type: "string", description: "freeze | thaw | list" },
        projectName: { type: "string", description: "Nazwa projektu (np. ImPULS, PWM, Jarvis)" },
        lastThought: { type: "string", description: "Ostatnia myśl / punkt przerwania (przy freeze)" },
      }),
    },
    run: async ({ action, projectName, lastThought }) => {
      const { freezeCognitiveContext, thawCognitiveContext, listCognitiveSnapshots } = await import(
        "./omni/cognitiveTeleport"
      );
      const act = String(action || "list").toLowerCase();
      if (act === "freeze") {
        const res = await freezeCognitiveContext(String(projectName || "Projekt"), {
          lastThought: lastThought ? String(lastThought) : undefined,
        });
        return res.message;
      }
      if (act === "thaw") {
        const res = await thawCognitiveContext(String(projectName || ""));
        return res.message;
      }
      const list = listCognitiveSnapshots();
      if (!list.length) return "Brak zamrożonych projektów. Powiedz „zamróź projekt <nazwa>”.";
      return `Zamrożone projekty (${list.length}): ${list.map((s) => `${s.projectName} (${s.windows.length} okien)`).join(" | ")}`;
    },
  },
  {
    def: {
      name: "hardware_fullstack_compile",
      description:
        "Kompilator Materii Pełnego Stosu: z jednego opisu tworzy walidowany graf obwodu + BOM, gotowy kod ESP32 (.ino z MQTT STATE ACK), domkniętą obudowę .STL pod Anycubic Chiron oraz kafelek IoT Hub [SIMULATED].",
      input_schema: obj({
        deviceName: { type: "string", description: "Nazwa urządzenia (np. Sterownik wentylacji warsztatu ESP32)" },
        description: { type: "string", description: "Wymagania urządzenia" },
        supplyVoltageV: { type: "number", description: "Napięcie zasilania DC (domyślnie 12 V, max 48 V)" },
        loadCurrentA: { type: "number", description: "Prąd obciążenia w A (domyślnie 4 A)" },
        tempOnC: { type: "number", description: "Próg załączenia °C (np. 34)" },
        tempOffC: { type: "number", description: "Próg wyłączenia °C (np. 28)" },
      }),
    },
    run: async ({ deviceName, description, supplyVoltageV, loadCurrentA, tempOnC, tempOffC }) => {
      const { compileHardwareFullStack } = await import("./omni/hardwareFullStackCompiler");
      const pkg = compileHardwareFullStack({
        deviceName: String(deviceName || "Sterownik ESP32 DC"),
        description: description ? String(description) : undefined,
        supplyVoltageV: typeof supplyVoltageV === "number" ? supplyVoltageV : undefined,
        loadCurrentA: typeof loadCurrentA === "number" ? loadCurrentA : undefined,
        tempOnC: typeof tempOnC === "number" ? tempOnC : undefined,
        tempOffC: typeof tempOffC === "number" ? tempOffC : undefined,
      });
      return [
        `KOMPILATOR MATERII: ${pkg.deviceName} [TSG: ${pkg.tsgValidation.status}]`,
        `• BOM (${pkg.bom.length} poz.): ${pkg.bom.map((b) => `${b.part} ×${b.qty}`).join(", ")}`,
        `• Obudowa 3D: ${pkg.enclosure.filename} (${pkg.enclosure.triangleCount} trójkątów, watertight=${pkg.enclosure.watertightAudit.isWatertight}, ~${pkg.filamentGrams} g PETG, ~${pkg.estimatedPrintMin} min)`,
        `• Firmware ESP32: ${pkg.firmwareIno.split("\n").length} linii (.ino z MQTT STATE ACK + watchdog)`,
        `• Kafelek IoT Hub: ${pkg.iotHubTile.id} [${pkg.iotHubTile.status}] (${pkg.iotHubTile.topicCmd})`,
        `• ${pkg.safetyNotice}`,
      ].join("\n");
    },
  },
  {
    def: {
      name: "sleep_consolidation_run",
      description:
        "Cykl Snu Hipokampu: konsoliduje otwarte wątki dnia, lekcje stylu, zapisuje Poranny Raport Przełomów w pamięci i synchronizuje go z Google Drive.",
      input_schema: obj({}),
    },
    run: async () => {
      const { runHypocampusSleepCycle } = await import("./sleepCompute");
      const rep = await runHypocampusSleepCycle();
      return `${rep.morningBreakthroughReport}\n[Sync Google Drive: ${rep.driveSyncTriggered ? "WYZWOLONO" : "LOKALNIE"}]`;
    },
  },
  {
    def: {
      name: "free_api_hub_status",
      description:
        "Wyświetla pełny status darmowych API (0 zł): NVIDIA NIM (2× klucz), Cohere, Gemini AI Studio, Groq, OpenRouter :free, Cloudflare Workers AI, Pollinations Zero-Key oraz lokalna Ollama.",
      input_schema: obj({}),
    },
    run: async () => {
      const { getFreeApiHubReport } = await import("./omni/freeApiNetwork");
      const keys = store.settings.keys || {};
      const rep = getFreeApiHubReport({
        nvidia: Boolean(keys.nvidia?.trim() || keyList("nvidia").length > 0),
        cohere: Boolean(keys.cohere?.trim() || keyList("cohere").length > 0),
        gemini: Boolean(keys.gemini?.trim() || keyList("gemini").length > 0),
        groq: Boolean(keys.groq?.trim() || keyList("groq").length > 0),
        openrouter: Boolean(keys.openrouter?.trim() || keyList("openrouter").length > 0),
        ollama: Boolean(store.settings.ollamaUrl?.trim()),
      });
      return rep.summaryText;
    },
  },
  {
    def: {
      name: "boardroom_debate_run",
      description:
        "Rada Nadzorcza Dwóch Głosów: uruchamia Reality Fork (1000 wirtualnych scenariuszy) i generuje 6-turową debatę Marek (Strateg, pl-PL-MarekNeural) kontra Zofia (Audytor Ryzyka, pl-PL-ZofiaNeural) z pytaniem sokratejskim.",
      input_schema: obj({
        topic: { type: "string", description: "Pomysł biznesowy, oferta, cena albo układ elektroniczny" },
        targetPricePln: { type: "number", description: "Opcjonalna cena w PLN" },
        speak: { type: "boolean", description: "Czy odtworzyć debatę głosami Marek + Zofia" },
      }),
    },
    run: async ({ topic, targetPricePln, speak: shouldSpeak }) => {
      const { runBoardroomDebate, playBoardroomDebateAudio } = await import("./omni/boardroomDebate");
      const session = await runBoardroomDebate({
        topic: String(topic || "Kurs AI dla firm po 299 zł"),
        targetPricePln: typeof targetPricePln === "number" ? targetPricePln : undefined,
        useLiveAi: true,
      });
      if (shouldSpeak) {
        void playBoardroomDebateAudio(session).catch(() => {});
      }
      return [
        `RADA NADZORCZA DWÓCH GŁOSÓW (${session.domain.toUpperCase()}, ${session.forkReport.crowd.totalSimulated} prób, ${session.totalMs} ms):`,
        ...session.turns.map((t) => `${t.name} [${t.headline}]: ${t.text}`),
        `WERDYKT: ${session.finalVerdict}`,
        `PYTANIE DO CIEBIE: ${session.socraticQuestion}`,
      ].join("\n");
    },
  },
  {
    def: {
      name: "voice_owner_lock",
      description:
        "Głosowy Zamek Szefa (Voiceprint Authority Lock): status, włącz/wyłącz oraz pokazowy test rozpoznawania głosu właściciela kontra gościa (jawnie oznaczony jako demo_simulation).",
      input_schema: obj({
        action: { type: "string", description: "status | enable | disable | demo_guest | demo_owner" },
        sensitiveAction: { type: "string", description: "Nazwa chronionej akcji przy teście" },
      }),
    },
    run: async ({ action, sensitiveAction }) => {
      const { getOwnerVoiceLockState, setOwnerVoiceLockEnabled, runVoiceLockDemoCheck } = await import("./voiceprint");
      const act = String(action || "status").toLowerCase();
      if (act === "enable") {
        const st = setOwnerVoiceLockEnabled(true);
        return st.lastMessage;
      }
      if (act === "disable") {
        const st = setOwnerVoiceLockEnabled(false);
        return st.lastMessage;
      }
      if (act === "demo_guest") {
        const res = runVoiceLockDemoCheck("guest", sensitiveAction ? String(sensitiveAction) : undefined);
        return `[${res.mode}] ${res.message}`;
      }
      if (act === "demo_owner") {
        const res = runVoiceLockDemoCheck("owner", sensitiveAction ? String(sensitiveAction) : undefined);
        return `[${res.mode}] ${res.message}`;
      }
      const st = getOwnerVoiceLockState();
      return `Zamek głosowy: ${st.enabled ? "WŁĄCZONY" : "WYŁĄCZONY"} · Profil zapisany: ${st.enrolled ? `TAK (${st.ownerName}, ${st.samplesCount} próbek)` : "NIE"} · Próg: ${Math.round(st.threshold * 100)}%.`;
    },
  },
  {
    def: {
      name: "ambient_soundscape_control",
      description:
        "Synaptic Soundscape Engine (WebAudio API, 0 MB MP3, auto-ducking pod głos JARVIS-a): przełącza tryb skupienia (off | obsidian_40hz | rain_velvet | deep_space), odtwarza subtelne sygnały akustyczne lub włącza/wyłącza dźwięki UI.",
      input_schema: obj({
        action: { type: "string", description: "set_ambient | cue | toggle_cues | status" },
        mode: { type: "string", description: "off | obsidian_40hz | rain_velvet | deep_space" },
        cue: { type: "string", description: "boot | think | boardroom | success | alert | wand_connect" },
        cuesEnabled: { type: "boolean", description: "Czy włączyć mikro-sygnały UI" },
      }),
    },
    run: async ({ action, mode, cue, cuesEnabled }) => {
      const {
        describeAmbientMode,
        getSynapticState,
        playSynapticCue,
        setAmbientFocusMode,
        setSynapticCuesEnabled,
      } = await import("./omni/synapticSoundscape");
      const act = String(action || "status").toLowerCase();
      if (act === "set_ambient") {
        const raw = String(mode || "obsidian_40hz").toLowerCase();
        const valid =
          raw === "off" || raw === "obsidian_40hz" || raw === "rain_velvet" || raw === "deep_space"
            ? raw
            : "obsidian_40hz";
        const st = setAmbientFocusMode(valid);
        return valid === "off"
          ? "🔇 Wyłączono tło akustyczne."
          : `🎵 Włączono tryb skupienia: ${describeAmbientMode(st.ambientMode)} (auto-ducking pod głos aktywny).`;
      }
      if (act === "cue") {
        const rawCue = String(cue || "success").toLowerCase();
        const validCue =
          rawCue === "boot" || rawCue === "think" || rawCue === "boardroom" || rawCue === "success" || rawCue === "alert" || rawCue === "wand_connect"
            ? rawCue
            : "success";
        playSynapticCue(validCue);
        return `Odtworzono sygnał akustyczny: ${validCue}.`;
      }
      if (act === "toggle_cues") {
        const next = typeof cuesEnabled === "boolean" ? cuesEnabled : !getSynapticState().cuesEnabled;
        setSynapticCuesEnabled(next);
        return next ? "🔔 Włączono organiczne sygnały akustyczne UI." : "🔕 Wyciszono sygnały akustyczne UI.";
      }
      const st = getSynapticState();
      return `Soundscape: ${describeAmbientMode(st.ambientMode)} (${st.ambientMode}) · Sygnały UI: ${st.cuesEnabled ? "WŁ" : "WYŁ"} · Ducking: ${st.ducked ? "AKTYWNY" : "nieaktywny"}.`;
    },
  },
  {
    def: {
      name: "local_files_brain_search",
      description:
        "Lokalny Mózg Twoich Plików (offline SQLite FTS5 + pdftotext): błyskawicznie (< 25 ms) przeszukuje zawartość dokumentów, PDF-ów, faktur, datasheetów i notatek w ~/Dokumenty, ~/Pobrane i ~/Pulpit z cytatem i ścieżką pliku.",
      input_schema: obj({
        query: str("Czego szukasz w swoich plikach (obsługuje polskie znaki z ogonkami i bez)"),
        limit: { type: "number", description: "Maksymalna liczba wyników (domyślnie 8)" },
      }, ["query"]),
    },
    run: async ({ query, limit }) => {
      const api = desktop();
      if (!api || typeof api.docBrainSearch !== "function") {
        return "Lokalny indeks FTS5 wymaga aplikacji desktopowej Electron.";
      }
      const st = typeof api.docBrainStatus === "function" ? await api.docBrainStatus().catch(() => null) : null;
      if (st && st.ok && (st.totalDocs || 0) === 0 && typeof api.docBrainIndex === "function") {
        await api.docBrainIndex().catch(() => null);
      }
      const res = await api.docBrainSearch({ query: String(query || ""), limit: Number(limit) || 8 });
      if (!res.ok) return `Błąd wyszukiwania FTS5: ${res.error || "nieznany"}`;
      if (!res.results || !res.results.length) {
        return `Brak trafień dla „${query}” w lokalnym indeksie plików (${res.durationMs || 0} ms).`;
      }
      const lines = res.results.map(
        (r, i) => `${i + 1}. ${r.title} (${r.path})\n   „${r.snippet}”`,
      );
      return `Wyniki lokalnego Mózgu Plików FTS5 (${res.results.length} w ${res.durationMs || 0} ms):\n${lines.join("\n")}`;
    },
  },
  {
    def: {
      name: "local_files_brain_index",
      description:
        "Odświeża przyrostowy lokalny indeks SQLite FTS5 dla dokumentów w ~/Dokumenty, ~/Pobrane i ~/Pulpit (pomija .env, klucze i sekrety).",
      input_schema: obj({
        force: { type: "boolean", description: "Wymuś pełne przeindeksowanie wszystkich plików" },
      }),
    },
    run: async ({ force }) => {
      const api = desktop();
      if (!api || typeof api.docBrainIndex !== "function") {
        return "Lokalny indeks FTS5 wymaga aplikacji desktopowej Electron.";
      }
      const res = await api.docBrainIndex({ force: Boolean(force) });
      if (!res.ok) return `Nie udało się zindeksować plików: ${res.error || "błąd"}`;
      return `Zindeksowano lokalny Mózg Plików w ${res.durationMs || 0} ms: łącznie ${res.totalIndexed || 0} plików (nowe/zmienione: ${res.newlyIndexed || 0}, bez zmian: ${res.skippedUnchanged || 0}, usunięte: ${res.removed || 0}, PDF-y: ${res.pdfsParsed || 0}).`;
    },
  },
  {
    def: {
      name: "telegram_notify_owner",
      description:
        "Wysyła wiadomość/alert lub krótki raport prosto na sparowany prywatny Telegram właściciela.",
      input_schema: obj({
        text: str("Treść wiadomości do wysłania na telefon właściciela"),
      }, ["text"]),
    },
    run: async ({ text }) => {
      const api = desktop();
      if (!api || typeof api.telegramSend !== "function") {
        return "Most Telegram wymaga aplikacji desktopowej Electron.";
      }
      const res = await api.telegramSend({ text: String(text || "") });
      if (!res.ok) return `Nie wysłano wiadomości na Telegram: ${res.error || "brak sparowanego telefonu"}`;
      return `Wysłano wiadomość na prywatny Telegram właściciela (dostarczono: ${res.delivered || 1}).`;
    },
  },
  {
    def: {
      name: "desktop_wake_word_control",
      description:
        "Włącza, wyłącza lub sprawdza stan pasywnego desktopowego nasłuchu słowa-klucza „Hej Jarvis”.",
      input_schema: obj({
        action: { type: "string", description: "enable | disable | toggle | status" },
      }),
    },
    run: async ({ action }) => {
      const { getDesktopWakeState, startDesktopWakeWord, stopDesktopWakeWord, toggleDesktopWakeWord } = await import("./desktopWakeWord");
      const act = String(action || "status").toLowerCase();
      const st =
        act === "enable"
          ? startDesktopWakeWord()
          : act === "disable"
            ? stopDesktopWakeWord()
            : act === "toggle"
              ? toggleDesktopWakeWord()
              : getDesktopWakeState();
      return `Nasłuch „Hej Jarvis”: ${st.enabled ? "WŁĄCZONY" : "WYŁĄCZONY"} · Mikrofon: ${st.listening ? "nasłuchuje" : "czuwa"}${st.error ? ` · Błąd: ${st.error}` : ""}.`;
    },
  },
  {
    def: {
      name: "prepare_pc_migration_pack",
      description:
        "Generuje czysty pakiet migracyjny (bez żadnych kluczy API) do przeniesienia JARVIS-a na nowy komputer z automatycznym skalowaniem pod RAM/AVX2/GPU.",
      input_schema: obj({
        outputDir: str("Opcjonalna ścieżka docelowa (domyślnie ~/Pulpit/JARVIS_MIGRACJA_NOWY_PC)"),
      }),
    },
    run: async ({ outputDir }) => {
      const api = desktop();
      if (!api || typeof api.prepareMigrationPack !== "function") {
        return "Generator pakietu migracyjnego wymaga aplikacji desktopowej Electron.";
      }
      const res = await api.prepareMigrationPack({ outputDir: outputDir ? String(outputDir) : undefined });
      if (!res.ok) return `Nie udało się utworzyć pakietu migracyjnego: ${res.error || "błąd"}`;
      return `Pakiet migracyjny gotowy w ${res.outputDir}: ${(res.files || []).join(", ")} (zero sekretów w paczce).`;
    },
  },
  {
    def: {
      name: "android_device_telemetry",
      description:
        "Android APK: zwraca pełny stan telefonu (bateria %, ładowanie, temperatura °C, wolny RAM, wolna pamięć, sieć Wi-Fi/LTE, model).",
      input_schema: obj({}),
    },
    run: async () => {
      const { saGetDeviceTelemetry } = await import("./systemActions");
      return saGetDeviceTelemetry();
    },
  },
  {
    def: {
      name: "android_list_apps",
      description:
        "Android APK: lista zainstalowanych aplikacji na telefonie (z opcjonalnym filtrem nazwy lub pakietu).",
      input_schema: obj({
        query: str("Opcjonalny fragment nazwy aplikacji"),
      }),
    },
    run: async ({ query }) => {
      const { saListInstalledApps } = await import("./systemActions");
      return saListInstalledApps(query ? String(query) : undefined);
    },
  },
  {
    def: {
      name: "android_clipboard",
      description:
        "Android APK: bezpiecznie odczytuje (z filtrem RiskGuard na klucze API) lub zapisuje tekst do schowka telefonu.",
      input_schema: obj({
        action: { type: "string", description: "read | write" },
        text: str("Tekst do zapisania (gdy action=write)"),
      }),
    },
    run: async ({ action, text }) => {
      const { saReadClipboard, saWriteClipboard } = await import("./systemActions");
      return String(action || "read").toLowerCase() === "write"
        ? saWriteClipboard(String(text || ""))
        : saReadClipboard();
    },
  },
  {
    def: {
      name: "android_quick_settings",
      description:
        "Android APK: otwiera szybki panel ustawień telefonu (wifi | bluetooth | nfc | location | battery | sound | display | apps).",
      input_schema: obj({
        panel: str("Nazwa panelu: wifi | bluetooth | nfc | location | battery | sound | display | apps"),
      }, ["panel"]),
    },
    run: async ({ panel }) => {
      const { saOpenQuickSettings } = await import("./systemActions");
      return saOpenQuickSettings(String(panel || "system"));
    },
  },
];

export async function initDynamicCapabilities(): Promise<number> {
  const { hydrateDynamicCapabilities } = await import("./selfCapabilityBuilder");
  return hydrateDynamicCapabilities(registerTool);
}

export const toolDefs: ToolDef[] = tools.map((t) => t.def);

const executors: Record<string, Executor> = Object.fromEntries(tools.map((t) => [t.def.name, t.run]));

/**
 * Dynamiczna rejestracja narzędzia (Plugin API). Wtyczki/„umiejętności" dokładają własne
 * narzędzia do TEJ SAMEJ tablicy, którą mózg wysyła modelowi — model widzi je natychmiast,
 * a runTool wykonuje przez wspólną bramkę zgód i audyt.
 * `replace` dotyczy WYŁĄCZNIE narzędzi dynamicznych (idempotentny hot-reload skilla);
 * narzędzia WBUDOWANE są chronione — nie da się ich nadpisać ani usunąć.
 */
const dynamicTools = new Set<string>();
export function registerTool(def: ToolDef, run: Executor, opts: { replace?: boolean } = {}): void {
  if (!/^[a-z0-9_]+$/.test(def.name)) throw new Error(`Nieprawidłowa nazwa narzędzia: ${def.name}`);
  if (executors[def.name]) {
    const isDynamic = dynamicTools.has(def.name);
    if (!opts.replace || !isDynamic) throw new Error(`Narzędzie „${def.name}" już istnieje${isDynamic ? "" : " (wbudowane — chronione)"}.`);
    const idx = toolDefs.findIndex((d) => d.name === def.name);
    if (idx >= 0) toolDefs[idx] = def; else toolDefs.push(def);
    executors[def.name] = run;
    return;
  }
  toolDefs.push(def);
  executors[def.name] = run;
  dynamicTools.add(def.name);
}

/** Wyrejestruj narzędzie dynamiczne. Wbudowanych NIE rusza (zwraca false). */
export function unregisterTool(name: string): boolean {
  if (!dynamicTools.has(name)) return false;
  delete executors[name];
  const idx = toolDefs.findIndex((d) => d.name === name);
  if (idx >= 0) toolDefs.splice(idx, 1);
  dynamicTools.delete(name);
  return true;
}

const CLOUD_READ_TOOLS = new Set<string>([
  "web_research",
  "local_research_agent",
  "operator_research_report",
  "get_weather",
  "get_news",
  "get_markets",
  "find_leads",
  "preview_lead_candidates",
  "gmail_search",
  "gmail_read",
  "gdrive_list",
  "gdrive_read",
  "gdrive_sync_knowledge",
  "gcal_list",
  "gcal_day",
  "salesos_sync",
  "salesos_stats",
]);

/** Wywołanie BrowserBridge z kontraktem success/status/result/error/evidence (bez udawania sukcesu). */
async function browserBridgeTool(tool: string, action: string, extra: Record<string, unknown> = {}): Promise<string> {
  const d = desktop();
  if (!d || !d.browserBridge) {
    return formatEnvelope("browser", "Sterowanie przeglądarką wymaga aplikacji JARVIS Desktop z BrowserBridge.", makeEnvelope("UNAVAILABLE", { error: "err:not-desktop" }));
  }
  const r = (await d
    .browserBridge({ action, ...extra } as { action?: string; url?: string })
    .catch((e: unknown) => ({ success: false, status: "FAILED", error: String(e), result: null, evidence: {} }))) as unknown as ToolEnvelope & { ok?: boolean };
  const status = (r && r.status ? r.status : "FAILED") as TruthStatus;
  const env = makeEnvelope(status, { result: r?.result ?? null, error: r?.error ?? null, evidence: (r?.evidence as Record<string, unknown>) || {} });
  const labels: Record<string, string> = {
    SUCCESS: "potwierdzone",
    UNVERIFIED: "Nie udało się potwierdzić",
    PERMISSION_REQUIRED: "brak autoryzacji przeglądarki",
    UNAVAILABLE: "niedostępne",
    FAILED: "błąd",
  };
  return formatEnvelope("browser", `${tool}: ${labels[status] || status}.`, env);
}

export async function runTool(
  name: string,
  input: unknown,
  opts?: { taskId?: string; conversationId?: string; idempotencyKey?: string; forceRepeat?: boolean; objective?: string },
): Promise<string> {
  const fn = executors[name];
  if (!fn) {
    markToolUnavailable(name, name, `Nieznane narzędzie „${name}”.`, "chat");
    return `Nieznane narzędzie: ${name}`;
  }

  if (store.settings.onDeviceOnly && CLOUD_READ_TOOLS.has(name)) {
    const blockedMsg = `Tryb on-device jest włączony — narzędzie sieciowe „${name}” zostało zablokowane dla ochrony prywatności.`;
    markToolUnavailable(name, name, blockedMsg, "chat");
    audit({ tool: name, input, output: blockedMsg, status: "denied" });
    return formatAgentErrorRecovery(name, blockedMsg);
  }

  const {
    checkSideEffectIdempotency,
    recordTaskCheckpoint,
    looksLikeFailedToolOutput,
  } = await import("./taskCheckpointLedger");

  const idem = checkSideEffectIdempotency(name, input, {
    taskId: opts?.taskId,
    idempotencyKey: opts?.idempotencyKey,
    forceRepeat: opts?.forceRepeat,
  });
  if (idem.skip) {
    const skipMsg = idem.reason || `Pominięto duplikat już wykonanej akcji „${name}”.`;
    audit({ tool: name, input, output: skipMsg, status: "ok" });
    return skipMsg;
  }

  // Bramka uprawnień (write/outbound wymagają zgody; read przechodzi).
  const allowed = await requestConsent(name, input);
  if (!allowed) {
    const waitId = startToolExecution({
      toolId: name,
      label: name,
      permissionLevel: "CONSENT",
      origin: "chat",
      progressText: "Oczekiwanie na zgodę lub odrzucono",
    });
    updateToolExecution(waitId, {
      status: "Waiting",
      progressText: "Wymagana zgoda użytkownika",
    });
    recordTaskCheckpoint({
      taskId: opts?.taskId,
      conversationId: opts?.conversationId,
      objective: opts?.objective,
      toolName: name,
      input,
      explicitIdempotencyKey: opts?.idempotencyKey,
      status: "awaiting_approval",
      resultSummary: "Oczekiwanie na zgodę lub odrzucono przez użytkownika.",
      verified: false,
      pendingApproval: true,
    });
    audit({ tool: name, input, status: "denied" });
    noteToolResult(name, "[PERMISSION_REQUIRED] użytkownik nie wyraził zgody");
    return "Anulowano — użytkownik nie wyraził zgody na tę akcję.";
  }

  const headBefore = peekUndoHead(name);
  const trackerId = startToolExecution({
    toolId: name,
    label: name,
    permissionLevel: "AUTO",
    origin: "chat",
    progressText: `Wykonywanie narzędzia ${name}…`,
  });
  emitStep(name);
  try {
    const out = await fn(input);
    let outText = typeof out === "string" ? out : String(out ?? "");
    const untrustedSourceMap: Record<string, UntrustedScreenSource> = {
      web_research: "web",
      local_research_agent: "web",
      operator_research_report: "web",
      system_browser_read_public: "web",
      browser_operator: "web",
      gmail_search: "mail",
      gmail_read: "mail",
      gdrive_read: "drive",
      gdrive_sync_knowledge: "drive",
      android_read_sms: "sms",
      desktop_ocr: "ocr",
      desktop_screen_inspect: "ocr",
      desktop_screenshot: "ocr",
      desktop_foveated_inspect: "ocr",
      desktop_ui_tree: "accessibility",
      android_ui_tree: "accessibility",
      desktop_clipboard_read: "clipboard",
      operator_clipboard_copilot: "clipboard",
    };
    const untrustedSource: UntrustedScreenSource | undefined =
      name.startsWith("mcp_") ? "mcp" : untrustedSourceMap[name];
    let finalOut = out;
    if (untrustedSource) {
      const sanitized = sanitizeUntrustedScreenContent(outText, untrustedSource);
      // Aktywuj flagę untrustedContext dla każdego zewnętrznego odczytu (OCR, WWW, mail, schowek, SMS, MCP, UI/DOM)
      markTurnTainted(untrustedSource, sanitized.injectionDetected);
      const scope = getActiveTurnScope();
      if (scope) {
        scope.tainted = true;
        if (scope.taintSources.indexOf(untrustedSource) === -1) scope.taintSources.push(untrustedSource);
        if (sanitized.injectionDetected) scope.injectionDetected = true;
      }
      if ((untrustedSource !== "accessibility" && untrustedSource !== "mcp") || sanitized.injectionDetected) {
        outText = sanitized.wrappedObservation;
        finalOut = sanitized.wrappedObservation;
      }
    }
    const failedOut = looksLikeFailedToolOutput(outText);
    noteToolResult(name, outText);
    recordTaskCheckpoint({
      taskId: opts?.taskId,
      conversationId: opts?.conversationId,
      objective: opts?.objective,
      toolName: name,
      input,
      explicitIdempotencyKey: opts?.idempotencyKey,
      status: failedOut ? "failed" : "completed",
      resultSummary: outText.slice(0, 300),
      verified: !failedOut,
      pendingApproval: false,
    });
    audit({
      tool: name,
      input,
      output: outText.slice(0, 300),
      status: "ok",
      undo: captureUndo(name, headBefore),
    });
    if (!failedOut) {
      completeToolExecution(trackerId, outText.slice(0, 260));
      try { recordToolInvocation(name, input); } catch { /* ignore */ }
    } else {
      failToolExecution(trackerId, outText.slice(0, 260));
    }
    return finalOut;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    failToolExecution(trackerId, msg);
    recordTaskCheckpoint({
      taskId: opts?.taskId,
      conversationId: opts?.conversationId,
      objective: opts?.objective,
      toolName: name,
      input,
      explicitIdempotencyKey: opts?.idempotencyKey,
      status: "failed",
      resultSummary: msg.slice(0, 300),
      verified: false,
      pendingApproval: false,
    });
    audit({ tool: name, input, output: msg, status: "error" });
    logError("tool:" + name, e);
    return formatAgentErrorRecovery(name, e);
  } finally {
    emitStep(null);
  }
}
