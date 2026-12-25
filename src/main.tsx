import React, { Suspense } from "react";
import ReactDOM from "react-dom/client";
import ErrorBoundary from "./components/ErrorBoundary";
import ScreenSkeleton from "./components/ScreenSkeleton";
import { toast } from "./lib/toast";
import "./styles/tokens.css";
import "./styles/index.css";
import "./styles/tacticalStudio.css";
import "./styles/sovereignNexus.css";
import "./styles/adaptiveCommandCenter.css";
import "./styles/sovereignLuxuryWow.css";
import "./styles/forgeMatrixFoundry.css";
import "./styles/sovereignMatrixDesktop.css";
import { installSecretsVault } from "./lib/secretsVault";
import { ensureOwnerDefaultAutonomy } from "./lib/permissions";
import { applyPerformanceProfile } from "./lib/performanceProfile";
import { setChatStorageWarner } from "./lib/chats";
import { installGlobalFaultShield, lazyWithRetry } from "./lib/faultShield";
import { initWindowSyncBus } from "./lib/windowSyncBus";
import { applyUiScaleFromPrefs } from "./lib/windowRegistry";

// Kompatybilność Chrome 79 / Samsung S9 (ES2019): bezpieczne polyfille dla `replaceAll` (ES2021)
// oraz `structuredClone` (Chrome 98+, używane wewnętrznie m.in. przez pdfjs-dist).
if (typeof (String.prototype as unknown as { replaceAll?: unknown }).replaceAll !== "function") {
  Object.defineProperty(String.prototype, "replaceAll", {
    configurable: true,
    writable: true,
    value(search: string | RegExp, replacement: string | ((substring: string, ...args: unknown[]) => string)): string {
      if (search instanceof RegExp) {
        if (search.flags.indexOf("g") === -1) {
          throw new TypeError("String.prototype.replaceAll called with a non-global RegExp argument");
        }
        return this.replace(search, replacement as never);
      }
      return String(this).split(String(search)).join(typeof replacement === "function" ? replacement(String(search)) : String(replacement));
    },
  });
}
if (typeof globalThis.structuredClone !== "function") {
  (globalThis as unknown as { structuredClone: <T>(val: T) => T }).structuredClone = <T,>(val: T): T => {
    if (val === undefined || val === null || typeof val !== "object") return val;
    if (val instanceof Uint8Array) return new Uint8Array(val) as unknown as T;
    if (val instanceof ArrayBuffer) return val.slice(0) as unknown as T;
    return JSON.parse(JSON.stringify(val)) as T;
  };
}

// Opcjonalny, OPT-IN podgląd „Neural Interface" pod hash-route `#neural` — ładowany leniwie,
// więc framer-motion/Tailwind nie wchodzą do głównego bundla zwykłych użytkowników.
// Domyślnie (bez hasha) renderujemy klasyczny <App/> — zero zmian w produkcyjnym przepływie.
const App = lazyWithRetry(() => import("./App"));
const NeuralInterface = lazyWithRetry(() => import("./components/jarvis-ui/NeuralInterface"));
const ForgeStandalone = lazyWithRetry(() => import("./components/ForgeWorkspace"));
const ModuleWindowHost = lazyWithRetry(() => import("./components/ModuleWindowHost"));
const cleanHash = typeof location !== "undefined" ? location.hash.replace(/^#\/?/, "") : "";
const isNeural = cleanHash === "neural";
const isForgeStandalone = /^forge(\b|\/|$)/i.test(cleanHash);
const moduleHashMatch = cleanHash.match(/^module\/([a-z0-9_-]+)/i);
const standaloneModuleId = moduleHashMatch ? moduleHashMatch[1] : "";
const isModuleStandalone = Boolean(standaloneModuleId);
if (isForgeStandalone && typeof document !== "undefined") {
  document.title = "JARVIS Forge · Sovereign Matrix Workbench";
} else if (isModuleStandalone && typeof document !== "undefined") {
  document.title = `JARVIS · ${standaloneModuleId}`;
}
window.addEventListener("hashchange", () => location.reload()); // przełączanie #neural / #forge / #module/* ⇄ klasyczny
// Wycisz znany nieszkodliwy szum Chromium ResizeObserver podczas zmiany rozmiaru okna.
window.addEventListener("error", (ev) => {
  const msg = String(ev && ev.message ? ev.message : "");
  if (
    msg.indexOf("ResizeObserver loop completed with undelivered notifications") >= 0 ||
    msg.indexOf("ResizeObserver loop limit exceeded") >= 0
  ) {
    ev.stopImmediatePropagation();
    ev.preventDefault();
  }
});

installSecretsVault(); // szyfrowanie kluczy w spoczynku (no-op, gdy wyłączone)
ensureOwnerDefaultAutonomy(); // pełna autonomia właściciela UNRESTRICTED + optymalne ustawienia zakładka po zakładce
initWindowSyncBus(); // lekka szyna synchronizacji między wszystkimi oknami JARVIS
applyUiScaleFromPrefs(); // zastosuj zapamiętaną skalę UI (100% / 110% / 125%)

// Asynchroniczny rozruch demonów nieblokujących pierwszej klatki UI — uruchamiany WYŁĄCZNIE
// w oknie głównym, aby okna podrzędne (Forge / #module/*) nie duplikowały usług w tle.
const isChildWindow = isForgeStandalone || isModuleStandalone;
if (!isChildWindow) {
  void Promise.resolve().then(async () => {
  try {
    const [
      { recoverInterruptedTasks },
      { initAutonomousDriveMemorySync },
      { initPcKnowledgeRadar },
      { initPlugins },
      { initDynamicCapabilities },
      { initSystemMcp },
    ] = await Promise.all([
      import("./lib/autonomousTasks"),
      import("./lib/autonomousDriveMemory"),
      import("./lib/pcKnowledgeRadar"),
      import("./plugins"),
      import("./lib/tools"),
      import("./lib/systemMcp"),
    ]);
    recoverInterruptedTasks(); // bezpieczne przełączenie przerwanych zadań z poprzedniej sesji w PAUSED
    initAutonomousDriveMemorySync(); // automatyczny zapis i scalanie pamięci JARVIS-a na Google Drive
    initPcKnowledgeRadar(); // żywy radar programów, nowych instalacji i danych na komputerze
    initPlugins();
    void initDynamicCapabilities();
    initSystemMcp();
  } catch {
    /* izolacja błędu tła przed pierwszą klatką */
  }

  if (typeof window !== "undefined" && Boolean((window as { jarvisDesktop?: { readEnvConfig?: unknown } }).jarvisDesktop?.readEnvConfig)) {
    try {
      const [
        { hydratePermanentOwnerDefaults },
        { migrateExistingConfig },
        { runUnifiedBootAutoConnect },
        { verifyActiveBrainLive },
      ] = await Promise.all([
        import("./lib/credentialVault"),
        import("./lib/autocore/discovery"),
        import("./lib/autoBootConnect"),
        import("./lib/readinessGate"),
      ]);
      await hydratePermanentOwnerDefaults();
      migrateExistingConfig();
      await runUnifiedBootAutoConnect();
      await verifyActiveBrainLive({ force: true });
    } catch {
      /* cichy fallback startowy */
    }
  }
  });
} else if (typeof window !== "undefined" && Boolean((window as { jarvisDesktop?: { readEnvConfig?: unknown } }).jarvisDesktop?.readEnvConfig)) {
  void import("./lib/credentialVault").then(({ hydratePermanentOwnerDefaults }) => hydratePermanentOwnerDefaults()).catch(() => {});
}

// Profil wydajności: na słabszych urządzeniach (np. S9) włącz klasę low-power (CSS zdejmuje
// blur/ciężkie animacje). Pauzuj animacje, gdy aplikacja schowana (bateria/CPU).
applyPerformanceProfile();
document.addEventListener("visibilitychange", () => {
  document.documentElement.classList.toggle("app-hidden", document.hidden);
});

// Historia czatu: gdy pamięć jest pełna i trzeba było obciąć obrazy/starsze sesje, powiedz
// to użytkownikowi (koniec cichej degradacji widocznej tylko w konsoli). Throttling 1/min.
let lastChatWarn = 0;
setChatStorageWarner((r) => {
  const now = Date.now();
  if (now - lastChatWarn < 60_000) return;
  lastChatWarn = now;
  softReport(r.ok
    ? "Pamięć prawie pełna — skróciłem historię czatu (obrazy/starsze rozmowy). Zrób kopię i wyczyść stare."
    : "Pamięć pełna — nie zapisałem historii czatu. Wyczyść stare rozmowy albo zrób kopię.");
});

// Aktualizacje OTA: potwierdź wtyczce, że ta paczka DZIAŁA (inaczej cofnęłaby ją). No-op na web.
// Jeśli się nie uda (np. brak wtyczki w starym APK), logujemy — wtyczka i tak bezpiecznie cofnie paczkę.
void import("./lib/liveUpdate").then((m) => m.notifyLiveUpdateReady()).catch((e) => {
  console.warn("[JARVIS] OTA: nie potwierdziłem gotowości paczki (możliwy rollback przy następnym starcie).", e);
});

// Self-healing: błędy poza Reactem (asynchroniczne, sieciowe) nie giną w konsoli —
// JARVIS mówi o nich po ludzku, filtruje niegroźny szum (Abort/ResizeObserver) i odświeża
// nieaktualne chunki po aktualizacjach.
let lastGlobalToast = 0;
function softReport(msg: string): void {
  const now = Date.now();
  if (now - lastGlobalToast < 4000) return;
  lastGlobalToast = now;
  toast(msg);
}
installGlobalFaultShield({ onSoftNotice: softReport });

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary label="głównego interfejsu">
      {isForgeStandalone ? (
        <Suspense fallback={<ScreenSkeleton name="JARVIS Forge · Sovereign Matrix Workbench" />}>
          <ForgeStandalone standalone onClose={() => window.close()} />
        </Suspense>
      ) : isModuleStandalone ? (
        <Suspense fallback={<ScreenSkeleton name={`JARVIS · ${standaloneModuleId}`} />}>
          <ModuleWindowHost moduleId={standaloneModuleId} />
        </Suspense>
      ) : isNeural ? (
        <Suspense fallback={<ScreenSkeleton name="Neural Interface" />}>
          <NeuralInterface />
        </Suspense>
      ) : (
        <Suspense fallback={<ScreenSkeleton name="JARVIS 7.0" />}>
          <App />
        </Suspense>
      )}
    </ErrorBoundary>
  </React.StrictMode>,
);
