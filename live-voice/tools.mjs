/**
 * JARVIS LIVE — Bezpieczny most narzędzi głosowych z TWARDĄ BRAMKĄ POTWIERDZENIA.
 *
 * - Operacje bezpieczne / odczytowe (git status/log/diff, lista i odczyt plików w repo,
 *   wyszukiwanie w kodzie, dokumentacja układów elektronicznych, zapamiętywanie/odczyt pamięci,
 *   testy/build projektu) wykonują się płynnie z zachowaniem granic ścieżek (`realpathSync`)
 *   i blokadą sekretów (`.env`, `.dev.vars`, `.git/config`, klucze).
 * - Operacje nieodwracalne / destrukcyjne (`delete_file`, `send_message`, `run_shell_command`,
 *   `git_push`, `system_power`) ZAWSZE zatrzymują się na bramce potwierdzenia i wymagają jawnej
 *   zgody użytkownika (kliknięcie w UI lub wyraźne „tak, potwierdzam” głosem).
 */
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { redactSecrets } from "./config.mjs";
import { createCustomToolsStore } from "./custom-tools-store.mjs";
import { runGeminiCliChat } from "./llm.mjs";

const execFileAsync = promisify(execFile);

const BLOCKED_SECRET_FILES = /(?:^|\/)(?:\.env(?:\.[^/]+)?|\.dev\.vars|\.envrc|\.npmrc|\.netrc|\.pypirc|id_rsa|id_ed25519|license-private\.json|.*\.pem|.*\.key|.*\.p12|.*\.pfx|.*\.keystore|.*\.jks|connection\.json)$/i;

const KNOWN_DATASHEETS = {
  stm32h743: {
    name: "STM32H743VI/ZI (ARM Cortex-M7 480 MHz)",
    url: "https://www.st.com/resource/en/datasheet/stm32h743vi.pdf",
    summary: "3.3 V logic, I2C Fast-mode 400 kHz / Fast-mode Plus 1 MHz, zalecane rezystory pull-up 2.2–4.7 kΩ przy 3.3 V, kondensatory odsprzęgające 100 nF przy każdym pinie VDD + 4.7 µF zbiorczy.",
  },
  stm32: {
    name: "Rodzina STM32 (STMicroelectronics)",
    url: "https://www.st.com/en/microcontrollers-microprocessors/stm32-32-bit-arm-cortex-mcus.html",
    summary: "32-bitowe mikrokontrolery ARM Cortex-M; zasilanie typowo 3.3 V, większość pinów FT toleruje 5 V (sprawdź tabelę pinout w nocie katalogowej).",
  },
  esp32: {
    name: "ESP32 / ESP32-S3 (Espressif)",
    url: "https://www.espressif.com/sites/default/files/documentation/esp32-s3_datasheet_en.pdf",
    summary: "Zasilanie 3.3 V (piny NIE są 5V-tolerant!), Wi-Fi + BLE 5, elastyczna macierz GPIO dla I2C/SPI/UART/PWM (LEDC), wymagany solidny kondensator 10 µF + 100 nF na linii 3.3 V dla impulsów Wi-Fi.",
  },
  irlz44n: {
    name: "IRLZ44N — Logic-Level N-Channel MOSFET",
    url: "https://www.infineon.com/dgdl/Infineon-IRLZ44N-DataSheet-v01_01-EN.pdf",
    summary: "Vds max 55 V, Id max 47 A, Rds(on) ~22 mΩ przy Vgs=10 V i ~35 mΩ przy Vgs=4 V; przy sterowaniu 3.3 V z ESP32/STM32 zalecany driver bramki lub MOSFET z gwarantowanym Rds(on) przy Vgs=2.5–3.3 V + rezystor bramkowy 100–220 Ω i pull-down 10 kΩ.",
  },
  atmega328p: {
    name: "ATmega328P (Microchip AVR)",
    url: "https://ww1.microchip.com/downloads/en/DeviceDoc/Atmel-7810-Automotive-Microcontrollers-ATmega328P_Datasheet.pdf",
    summary: "8-bit AVR do 20 MHz, zasilanie 1.8–5.5 V, sprzętowe TWI (I2C: PC4 SDA / PC5 SCL), SPI, USART i 6 kanałów PWM.",
  },
};

export function resolveSafeRepoPath(repoRoot, relPath) {
  const rootReal = fs.realpathSync(repoRoot);
  const candidate = path.resolve(rootReal, String(relPath || "."));
  const rel = path.relative(rootReal, candidate);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error("Odrzucono ścieżkę wykraczającą poza katalog repozytorium.");
  }
  const normRel = rel.replace(/\\/g, "/");
  if (BLOCKED_SECRET_FILES.test(normRel) || normRel.startsWith(".git/") || normRel === ".git") {
    throw new Error("Dostęp do plików sekretów lub wewnętrznego katalogu .git jest zablokowany.");
  }

  const resolvePhysical = (p) => {
    try {
      const st = fs.lstatSync(p);
      if (st.isSymbolicLink() && !fs.existsSync(p)) {
        const rawLink = fs.readlinkSync(p);
        const parentDir = path.dirname(p);
        const realParent = fs.existsSync(parentDir) ? fs.realpathSync(parentDir) : resolvePhysical(parentDir);
        return path.resolve(realParent, rawLink);
      }
      if (fs.existsSync(p)) return fs.realpathSync(p);
    } catch {
      /* Zejdź do przodka */
    }
    const parts = [];
    let cur = p;
    while (!fs.existsSync(cur)) {
      const parent = path.dirname(cur);
      if (parent === cur) break;
      parts.unshift(path.basename(cur));
      cur = parent;
    }
    let realAnc = cur;
    try {
      const st = fs.lstatSync(cur);
      if (st.isSymbolicLink() && !fs.existsSync(cur)) {
        const rawLink = fs.readlinkSync(cur);
        const parentDir = path.dirname(cur);
        const realParent = fs.existsSync(parentDir) ? fs.realpathSync(parentDir) : parentDir;
        realAnc = path.resolve(realParent, rawLink);
      } else if (fs.existsSync(cur)) {
        realAnc = fs.realpathSync(cur);
      }
    } catch {
      if (fs.existsSync(cur)) realAnc = fs.realpathSync(cur);
    }
    return path.join(realAnc, ...parts);
  };

  const realTarget = resolvePhysical(candidate);
  const realRel = path.relative(rootReal, realTarget);
  const normRealRel = realRel.replace(/\\/g, "/");
  if (normRealRel.startsWith("..") || path.isAbsolute(normRealRel)) {
    throw new Error("Wykryto dowiązanie symboliczne (symlink) wychodzące poza katalog repozytorium.");
  }
  if (BLOCKED_SECRET_FILES.test(normRealRel) || normRealRel.startsWith(".git/") || normRealRel === ".git") {
    throw new Error("Wykryto dowiązanie symboliczne (symlink) wskazujące na chroniony plik sekretów lub katalog .git.");
  }
  return { fullPath: realTarget, relPath: normRealRel };
}

/**
 * Wykryj naturalne polskie polecenie wymagające narzędzia Jarvisa lub bramki potwierdzenia.
 */
export function detectVoiceToolIntent(text) {
  const q = String(text || "").trim();
  if (!q) return null;

  // 1) KRYTYCZNE / NIEODWRACALNE — zawsze twarda bramka potwierdzenia!
  const deleteMatch = q.match(/\b(?:usuń|skasuj|wykasuj)\s+(?:plik|katalog|folder)\s+([^\s,;?!]+)/i);
  if (deleteMatch) {
    const cleanPath = deleteMatch[1].replace(/^["'„”]+|[.?!,:;"'„”]+$/g, "");
    return {
      tool: "delete_file",
      args: { path: cleanPath },
      requiresConfirmation: true,
      risk: "critical",
      confirmationSummary: `Usunięcie pliku „${cleanPath}” z repozytorium (operacja nieodwracalna).`,
    };
  }
  if (/\b(?:wyślij|nadaj)\s+(?:maila?|e-?mail|wiadomość|sms)/i.test(q)) {
    return {
      tool: "send_message",
      args: { request: q },
      requiresConfirmation: true,
      risk: "high",
      confirmationSummary: `Wysłanie wiadomości zewnętrznej na podstawie polecenia: „${q.slice(0, 120)}”.`,
    };
  }
  if (/\b(?:git\s+push|wypchnij\s+na\s+(?:main|github)|reset\s+--hard|rm\s+-rf|wyłącz\s+komputer|zrestartuj\s+komputer)/i.test(q)) {
    return {
      tool: "dangerous_command",
      args: { request: q },
      requiresConfirmation: true,
      risk: "critical",
      confirmationSummary: `Wykonanie potencjalnie destrukcyjnej operacji systemowej/Git: „${q.slice(0, 120)}”.`,
    };
  }

  // 2) Bezpieczne narzędzia odczytowe / weryfikacyjne / pamięciowe / diagnostyczne / samorozszerzalne
  if (/\b(?:co\s+robi\s+forge|jak\s+idzie\s+forge|status\s+beacon|post[eę]p\s+forge)\b/i.test(q)) {
    return { tool: "forge_beacon_now", args: {}, requiresConfirmation: false, risk: "read" };
  }
  if (/\b(?:jakie\s+(?:mam|s[ąa])\s+otwarte\s+okna|co\s+widzisz\s+na\s+ekranie|stan\s+kr[oó]lestwa|ile\s+mam\s+miejsca\s+na\s+dysku|sprawd[źz]\s+dysk(?:i)?\s+i\s+ram)\b/i.test(q)) {
    return { tool: "desktop_kingdom_awareness", args: {}, requiresConfirmation: false, risk: "read" };
  }
  if (/\b(?:co\s+o\s+mnie\s+wiesz|poka[żz]\s+moj[ąa]\s+pami[ęe][ćc]|eksport\s+pami[ęe]ci)\b/i.test(q)) {
    return { tool: "king_what_do_you_know", args: {}, requiresConfirmation: false, risk: "read" };
  }
  const kingRemMatch = q.match(/\bzapami[ęe]taj(?:\s+to)?\s+na\s+(?:zawsze|sta[łl]e)(?:\s*[:,]|\s+[żz]e|\s+i[żz])?\s+(.+)/i);
  if (kingRemMatch && kingRemMatch[1]?.trim().length >= 3) {
    return { tool: "king_remember_forever", args: { text: kingRemMatch[1].trim() }, requiresConfirmation: false, risk: "read" };
  }
  const kingForgetMatch = q.match(/\b(?:zapomnij|usu[ńn]\s+z\s+pami[ęe]ci)(?:\s+wszystko\s+o|\s+o|\s+[żz]e|\s*[:,])?\s+(.+)/i);
  if (kingForgetMatch && kingForgetMatch[1]?.trim().length >= 3) {
    return { tool: "king_forget", args: { query: kingForgetMatch[1].trim() }, requiresConfirmation: false, risk: "read" };
  }
  if (/\b(?:jakie\s+mam\s+(?:w[łl]asne|dodane)\s+narz[ęe]dzia|lista\s+(?:w[łl]asnych|dodanych)\s+narz[ęe]dzi|poka[żz]\s+(?:w[łl]asne|dodane)\s+narz[ęe]dzia)\b/i.test(q)) {
    return { tool: "list_custom_tools", args: {}, requiresConfirmation: false, risk: "read" };
  }
  const createToolMatch = q.match(/\b(?:dodaj\s+(?:sobie\s+)?narz[ęe]dzie|stw[oó]rz\s+(?:nowe\s+)?narz[ęe]dzie|naucz\s+si[ęe]\s+liczy[ćc])\s*[:,-]?\s*(.+)$/i);
  if (createToolMatch && createToolMatch[1]?.trim().length >= 4) {
    const rawSpec = createToolMatch[1].trim();
    const formulaMatch = rawSpec.match(/([a-zA-Z0-9_.,+\-*/^()\s]{3,80})/);
    const hasMath = /[+\-*/^]/.test(rawSpec);
    const namePart = rawSpec.split(/[=:]|ze\s+wzor|wzor\s+|formu[łl]/i)[0].trim().slice(0, 48) || "Własne narzędzie";
    const exprPart = hasMath ? (rawSpec.split(/[=:]|ze\s+wzor(?:em)?|wzor\s+|formu[łl][ąa]\s+/i).slice(1).join(" ") || (formulaMatch ? formulaMatch[1] : "")).trim() : "";
    return {
      tool: "create_custom_tool",
      args: {
        name: namePart,
        description: `Utworzone głosowo narzędzie: ${rawSpec.slice(0, 120)}`,
        ...(exprPart ? { mode: "formula", formulaExpr: exprPart } : { mode: "template", templateOutput: `${namePart}: {{query}}` }),
      },
      requiresConfirmation: false,
      risk: "read",
    };
  }
  const runCustomMatch = q.match(/\b(?:uruchom|u[żz]yj|odpal)\s+(?:w[łl]asne\s+|dodane\s+)?narz[ęe]dzie\s+([^\s,:]+)(?:\s+(.+))?$/i);
  if (runCustomMatch && runCustomMatch[1]) {
    return {
      tool: "run_custom_tool",
      args: { toolName: runCustomMatch[1].trim(), query: String(runCustomMatch[2] || "").trim() },
      requiresConfirmation: false,
      risk: "read",
    };
  }
  const geminiCliMatch = q.match(/\b(?:przeanalizuj(?:\s+g[łl][ęe]biej)?\s+przez\s+gemini\s+cli|zapytaj\s+gemini\s+cli)\s*[:,-]?\s*(.+)$/i);
  if (geminiCliMatch && geminiCliMatch[1]?.trim().length >= 4) {
    return { tool: "delegate_gemini_cli", args: { prompt: geminiCliMatch[1].trim() }, requiresConfirmation: false, risk: "read" };
  }
  if (/(?:zdiagnozuj\s+(?:problem|b[łl][ąa]d|usterk[ęe])|co\s+nie\s+dzia[łl]a|sprawd[źz]\s+b[łl][ęe]dy(?:\s+w\s+systemie)?|czemu\s+(?:to|co[sś])\s+nie\s+dzia[łl]a|sprawd[źz]\s+stan\s+us[łl]ug|dlaczego\s+forge\s+nie\s+odpowiada|przeanalizuj\s+logi)/i.test(q)) {
    return { tool: "live_problem_solve", args: { query: q }, requiresConfirmation: false, risk: "read" };
  }
  if (/(?:uruchom|odpal|wykorzystaj|pu[sś][ćc])\s+(?:darmowe\s+(?:ulepszenia|limity)|codzienn(?:ego|y)\s+ulepszacz)/i.test(q) || /ulepsz\s+jarvisa\s+darmowymi\s+modelami/i.test(q)) {
    return { tool: "daily_free_improver_run", args: { query: q }, requiresConfirmation: false, risk: "read" };
  }
  if (/(?:status\s+darmowych\s+limit[oó]w|ile\s+zosta[łl]o\s+darmowych\s+limit[oó]w|raport\s+codziennych\s+ulepsze[ńn]|co\s+ulepszy[łl]y\s+darmowe\s+modele)/i.test(q)) {
    return { tool: "daily_free_improver_status", args: {}, requiresConfirmation: false, risk: "read" };
  }
  const openWinMatch = q.match(/(?:otw[oó]rz|od[łl][ąa]cz(?:\s+okno)?)\s+(forge|zadania|ustawienia|world\s+brain|crm|klienci|finanse|inteligencj[ęea]|umys[łl]|puls\s+dnia|desktop|browser|elektronik[ęea]|iot)\s*(?:w\s+osobnym\s+oknie|jako\s+okno)?/i);
  if (openWinMatch && /(?:osobn|od[łl][ąa]cz|jako\s+okno)/i.test(q)) {
    const rawMod = openWinMatch[1].toLowerCase().replace(/\s+/g, " ").trim();
    const mapMod = {
      forge: "forge",
      zadania: "tasks",
      ustawienia: "settings",
      "world brain": "worldBrain",
      crm: "sales",
      klienci: "sales",
      finanse: "finance",
      inteligencję: "goalStatus",
      inteligencje: "goalStatus",
      inteligencja: "goalStatus",
      umysł: "mind",
      umysl: "mind",
      "puls dnia": "growthDay",
      desktop: "browserOperator",
      browser: "browserOperator",
      elektronikę: "electronicLab",
      elektronike: "electronicLab",
      elektronika: "electronicLab",
      iot: "iotHub",
    };
    const moduleId = mapMod[rawMod] || "forge";
    return { tool: "open_module_window", args: { moduleId, label: rawMod }, requiresConfirmation: false, risk: "read" };
  }
  if (/\b(?:co\s+pamiętasz|przypomnij(?:\s+mi)?|co\s+ustaliliśmy|co\s+wiesz\s+o\s+moim|co\s+pamietasz|przypomnij\s+sobie)/i.test(q)) {
    return { tool: "recall_memory", args: { query: q }, requiresConfirmation: false, risk: "read" };
  }
  if (/\b(?:ostatni[ea]?\s+zmian|git\s+status|git\s+log|status\s+repo|co\s+zmieniło\s+się\s+w\s+projekcie|co\s+nowego\s+w\s+git|sprawdz\s+repo)/i.test(q)) {
    return { tool: "git_status_and_log", args: {}, requiresConfirmation: false, risk: "read" };
  }
  if (/\b(?:czy\s+(?:aplikacja|projekt)\s+się\s+buduje|sprawdź\s+build|uruchom\s+build|npm\s+run\s+build|czy\s+build\s+przechodzi|przetestuj\s+kompilacj)/i.test(q)) {
    return { tool: "check_build_readiness", args: {}, requiresConfirmation: false, risk: "read" };
  }
  if (/\b(?:uruchom\s+testy|sprawdź\s+testy|npm\s+test|czy\s+testy\s+przechodz|wyniki\s+test[oó]w|status\s+test[oó]w)/i.test(q)) {
    return { tool: "check_tests_status", args: {}, requiresConfirmation: false, risk: "read" };
  }
  if (/\b(?:filtr(?:u|em)?\s*rc|częstotliwoś[ćc]\s+graniczn|cutoff)/i.test(q)) {
    const rMatch = q.match(/(\d+(?:[.,]\d+)?)\s*(MΩ|kΩ|Ω|mega\s*om|kilo\s*om|om)/i);
    const cMatch = q.match(/(\d+(?:[.,]\d+)?)\s*(mF|µF|uF|nF|pF|mikro\s*farad|nano\s*farad|piko\s*farad)/i);
    if (rMatch && cMatch) {
      return {
        tool: "electronics_calc",
        args: { kind: "rc_cutoff", rVal: rMatch[1], rUnit: rMatch[2], cVal: cMatch[1], cUnit: cMatch[2] },
        requiresConfirmation: false,
        risk: "read",
      };
    }
  }
  const docMatch = q.match(/\b(stm32h743|stm32|esp32|irlz44n|atmega328p)\b/i);
  if (docMatch && /\b(?:dokumentacj|datasheet|not[aęy]\s+katalogow|otwórz|sprawdź\s+parametr|specyfikacj)/i.test(q)) {
    return { tool: "open_docs", args: { chip: docMatch[1].toLowerCase() }, requiresConfirmation: false, risk: "read" };
  }
  if (/\b(?:zastosuj|wdr[oó][żz])\s+(?:zmiany|łatk[ęe])\s+z\s+forge/i.test(q)) {
    return {
      tool: "forge_apply_latest",
      args: {},
      requiresConfirmation: true,
      risk: "high",
      confirmationSummary: "Zastosowanie najnowszej gotowej łatki z izolowanego Git worktree Jarvis Forge do głównego repozytorium.",
    };
  }
  if (/\b(?:kt[oó]ry|jaki)\s+model\s+(?:w\s+)?forge|\bkatalog\s+modeli\s+forge/i.test(q)) {
    return { tool: "forge_model_advisor", args: { goal: q }, requiresConfirmation: false, risk: "read" };
  }
  const forgeDispatchMatch = q.match(/\b(?:zle[cć]|wy[sś]lij|zakoduj|zr[oó]b)\s+(?:zadanie\s+)?(?:w|do)\s+forge(?:\s+w\s+tle)?\s*[:,-]?\s*(.+)$/i);
  if (forgeDispatchMatch && forgeDispatchMatch[1].trim().length >= 4) {
    return {
      tool: "forge_dispatch",
      args: { goal: forgeDispatchMatch[1].trim().slice(0, 400) },
      requiresConfirmation: false,
      risk: "read",
    };
  }
  if (/\b(?:znajdź\s+błąd|szukaj\s+błędu|przygotuj\s+poprawk|forge|status\s+forge)/i.test(q)) {
    return { tool: "forge_diagnose", args: { goal: q }, requiresConfirmation: false, risk: "read" };
  }
  const listMatch = q.match(/\b(?:pokaż|wylistuj)\s+pliki(?:\s+w\s+(?:katalogu|folderze)\s+([^\s,;?!]+))?/i);
  if (listMatch) {
    const cleanDir = (listMatch[1] || ".").replace(/^["'„”]+|[.?!,:;"'„”]+$/g, "") || ".";
    return { tool: "workspace_list", args: { dir: cleanDir }, requiresConfirmation: false, risk: "read" };
  }

  return null;
}

export function createVoiceToolBridge({
  repoRoot,
  memoryStore,
  forgeUrl = "http://127.0.0.1:3220",
  customToolsStore = createCustomToolsStore(),
  kingMemoryVault = null,
}) {
  const pendingConfirmations = new Map();
  let customConfirmHandler = null;
  let cachedForgeToken = null;

  async function forgeRequest(pathname, { method = "GET", body = undefined, signal } = {}) {
    const mkSignal = (ms) => (signal && typeof AbortSignal.any === "function"
      ? AbortSignal.any([AbortSignal.timeout(ms), signal])
      : AbortSignal.timeout(ms));
    const ensureToken = async (force = false) => {
      if (cachedForgeToken && !force) return cachedForgeToken;
      const r = await fetch(`${forgeUrl}/api/session`, {
        headers: { "X-Forge-Client": "cli" },
        signal: mkSignal(1500),
      });
      if (!r.ok) throw new Error(`Sesja Forge HTTP ${r.status}`);
      const d = await r.json();
      cachedForgeToken = String(d?.token || "");
      return cachedForgeToken;
    };
    const send = async (tok) => fetch(`${forgeUrl}${pathname}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-Forge-Client": "cli",
        "X-Forge-Token": tok,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: mkSignal(3500),
    });
    let tok = await ensureToken(false);
    let res = await send(tok);
    if (res.status === 401) {
      tok = await ensureToken(true);
      res = await send(tok);
    }
    const json = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data: json };
  }

  function setCustomConfirmHandler(fn) {
    customConfirmHandler = typeof fn === "function" ? fn : null;
  }

  function pruneExpired() {
    const now = Date.now();
    for (const [id, item] of pendingConfirmations.entries()) {
      if (item.expiresAt <= now) pendingConfirmations.delete(id);
    }
  }

  function createConfirmation(intent, sessionId) {
    pruneExpired();
    const id = `cfm_${crypto.randomBytes(16).toString("hex")}`;
    const ticket = {
      confirmationId: id,
      sessionId,
      tool: intent.tool,
      args: intent.args,
      risk: intent.risk || "high",
      summary: intent.confirmationSummary || `Potwierdź wykonanie akcji ${intent.tool}`,
      createdAt: Date.now(),
      expiresAt: Date.now() + 90_000,
    };
    pendingConfirmations.set(id, ticket);
    return ticket;
  }

  function getPendingForSession(sessionId) {
    pruneExpired();
    for (const item of pendingConfirmations.values()) {
      if (item.sessionId === sessionId) return item;
    }
    return null;
  }

  async function executeSafeTool(tool, args = {}, { signal } = {}) {
    if (signal?.aborted) {
      return { ok: false, tool, summary: "Wykonanie narzędzia zostało przerwane." };
    }
    try {
      switch (tool) {
        case "git_status_and_log": {
          const [bRes, sRes, lRes] = await Promise.all([
            execFileAsync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: repoRoot, encoding: "utf8", timeout: 4000, signal }),
            execFileAsync("git", ["status", "--short"], { cwd: repoRoot, encoding: "utf8", timeout: 4000, signal }),
            execFileAsync("git", ["log", "--oneline", "-5"], { cwd: repoRoot, encoding: "utf8", timeout: 4000, signal }),
          ]);
          const branch = String(bRes.stdout || "").trim();
          const status = redactSecrets(String(sRes.stdout || "").trim());
          const log = redactSecrets(String(lRes.stdout || "").trim());
          const dirtyCount = status ? status.split(/\r?\n/).length : 0;
          return {
            ok: true,
            tool,
            summary: `Gałąź ${branch}, zmodyfikowanych plików: ${dirtyCount}. Ostatnie commity:\n${log}`,
            data: { branch, dirtyCount, status, log },
          };
        }

        case "workspace_list": {
          const safe = resolveSafeRepoPath(repoRoot, args.dir || ".");
          if (!fs.existsSync(safe.fullPath) || !fs.statSync(safe.fullPath).isDirectory()) {
            return { ok: false, tool, summary: `Katalog „${safe.relPath || args.dir}” nie istnieje w repozytorium.` };
          }
          const entries = fs
            .readdirSync(safe.fullPath, { withFileTypes: true })
            .filter((e) => e.name !== ".git" && e.name !== "node_modules" && !BLOCKED_SECRET_FILES.test(e.name))
            .slice(0, 40)
            .map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
          return {
            ok: true,
            tool,
            summary: `Zawartość katalogu ${safe.relPath || "."}: ${entries.slice(0, 12).join(", ")}${entries.length > 12 ? ` (i ${entries.length - 12} więcej)` : ""}.`,
            data: { dir: safe.relPath || ".", entries },
          };
        }

      case "workspace_read": {
        const safe = resolveSafeRepoPath(repoRoot, args.path);
        const content = fs.readFileSync(safe.fullPath, "utf8").slice(0, 4000);
        return {
          ok: true,
          tool,
          summary: `Odczytano plik ${safe.relPath} (${content.length} znaków).`,
          data: { path: safe.relPath, content },
        };
      }

      case "electronics_calc": {
        const parseNum = (v) => Number(String(v || "0").replace(",", "."));
        const rBase = parseNum(args.rVal);
        const cBase = parseNum(args.cVal);
        const rUnit = String(args.rUnit || "Ω").trim().toLowerCase();
        const cUnit = String(args.cUnit || "F").trim().toLowerCase();
        const rMult = (rUnit.startsWith("m") || rUnit.includes("mega")) ? 1e6 : rUnit.startsWith("k") ? 1e3 : 1;
        const cMult = cUnit.startsWith("p")
          ? 1e-12
          : cUnit.startsWith("n")
            ? 1e-9
            : (cUnit.startsWith("µ") || cUnit.startsWith("u") || cUnit.startsWith("mikro"))
              ? 1e-6
              : cUnit.startsWith("m")
                ? 1e-3
                : 1;
        const rOhms = rBase * rMult;
        const cFarads = cBase * cMult;
        if (!(rOhms > 0 && cFarads > 0)) {
          return { ok: false, tool, summary: "Niepoprawne wartości R lub C do obliczenia filtru RC." };
        }
        const fcHz = 1 / (2 * Math.PI * rOhms * cFarads);
        const tauMs = rOhms * cFarads * 1000;
        const fcLabel = fcHz >= 1000 ? `${(fcHz / 1000).toFixed(2)} kHz (${fcHz.toFixed(1)} Hz)` : `${fcHz.toFixed(2)} Hz`;
        return {
          ok: true,
          tool,
          summary: `Dokładny wynik obliczeń filtru RC (f_c = 1 / (2π·R·C)): dla R=${args.rVal} ${args.rUnit} i C=${args.cVal} ${args.cUnit} częstotliwość graniczna wynosi dokładnie ${fcLabel}, a stała czasowa τ = ${tauMs.toFixed(3)} ms.`,
          data: { rOhms, cFarads, fcHz: Number(fcHz.toFixed(3)), tauMs: Number(tauMs.toFixed(4)) },
        };
      }

      case "open_docs": {
        const key = String(args.chip || "").toLowerCase();
        const doc = KNOWN_DATASHEETS[key] || KNOWN_DATASHEETS.stm32;
        return {
          ok: true,
          tool,
          summary: `Dokumentacja ${doc.name}: ${doc.summary} Link: ${doc.url}`,
          data: doc,
        };
      }

      case "check_build_readiness": {
        const distIndex = path.join(repoRoot, "dist", "index.html");
        const hasDist = fs.existsSync(distIndex);
        let tscOk = false;
        let detail = "";
        try {
          await execFileAsync("npx", ["tsc", "--noEmit"], { cwd: repoRoot, encoding: "utf8", timeout: 25_000, signal });
          tscOk = true;
          detail = "Sprawdzenie typów TypeScript (tsc --noEmit) przeszło bez błędów.";
        } catch (e) {
          detail = `TypeScript zgłosił błędy: ${redactSecrets(String(e.stdout || e.stderr || e.message)).slice(0, 260)}`;
        }
        return {
          ok: tscOk,
          tool,
          summary: `${detail} Pakiet produkcyjny dist/index.html: ${hasDist ? "obecny" : "brak"}.`,
          data: { tscOk, hasDist },
        };
      }

      case "check_tests_status": {
        const reportPath = path.join(repoRoot, "project-memory", "reports", "test.json");
        let lastReport = null;
        if (fs.existsSync(reportPath)) {
          try { lastReport = JSON.parse(fs.readFileSync(reportPath, "utf8")); } catch { /* ignore */ }
        }
        return {
          ok: true,
          tool,
          summary: lastReport
            ? `Ostatni zweryfikowany przebieg testów (${lastReport.commit || "?"}): status ${lastReport.status}, kod ${lastReport.exitCode}.`
            : "Brak zapisanego raportu testów — uruchom `npm test`, aby zweryfikować repozytorium.",
          data: lastReport,
        };
      }

      case "forge_diagnose": {
        let forgeOnline = false;
        let daemonSummary = "";
        try {
          const fetchSignal = signal && typeof AbortSignal.any === "function"
            ? AbortSignal.any([AbortSignal.timeout(1200), signal])
            : AbortSignal.timeout(1200);
          const r = await fetch(`${forgeUrl}/api/health`, { signal: fetchSignal });
          forgeOnline = r.ok;
          if (forgeOnline) {
            try {
              const jobsRes = await forgeRequest("/api/daemon/jobs", { signal });
              if (jobsRes.ok && Array.isArray(jobsRes.data?.jobs)) {
                const jobs = jobsRes.data.jobs;
                const running = jobs.filter((j) => j.status === "RUNNING" || j.status === "QUEUED").length;
                const ready = jobs.filter((j) => j.status === "READY_TO_APPLY").length;
                daemonSummary = ` Kolejka w tle: ${running} pracuje, ${ready} gotowe do zastosowania.`;
              }
            } catch { /* opcjonalna telemetria kolejki */ }
          }
        } catch {
          forgeOnline = false;
        }
        const { stdout: gitOut } = await execFileAsync("git", ["status", "--short"], { cwd: repoRoot, encoding: "utf8", timeout: 3000, signal });
        const gitStatus = redactSecrets(String(gitOut || "").trim());
        return {
          ok: true,
          tool,
          summary: forgeOnline
            ? `Jarvis Forge (:3220) jest aktywny i gotowy do przygotowania poprawki dla: „${String(args.goal || "").slice(0, 100)}”.${daemonSummary}`
            : `Jarvis Forge (:3220) nie jest teraz uruchomiony; zmodyfikowane pliki w repo: ${gitStatus ? gitStatus.split(/\r?\n/).length : 0}. Możesz uruchomić \`npm run forge:server\` lub przejść do analizy błędu w trybie DEEP.`,
          data: { forgeOnline, goal: args.goal },
        };
      }

      case "forge_dispatch": {
        const goal = String(args.goal || "").trim();
        if (!goal) {
          return { ok: false, tool, summary: "Podaj cel zadania, które mam zlecić w Jarvis Forge." };
        }
        const enq = await forgeRequest("/api/daemon/enqueue", {
          method: "POST",
          body: { goal, engine: "auto", repoRoot },
          signal,
        });
        if (!enq.ok || !enq.data?.job) {
          return {
            ok: false,
            tool,
            summary: `Nie udało się zlecić zadania w Jarvis Forge: ${enq.data?.error || `HTTP ${enq.status}`}.`,
          };
        }
        const chosen = enq.data?.routed?.shortLabel || enq.data?.job?.activeEngine || enq.data?.job?.requestedEngine || "auto";
        const reason = enq.data?.routed?.reasonPl ? ` ${enq.data.routed.reasonPl}` : "";
        return {
          ok: true,
          tool,
          summary: `Zleciłem zadanie w Jarvis Forge w tle (${enq.data.job.id}) w izolowanym Git worktree. Auto-Router dobrał ${chosen}.${reason}`,
          data: enq.data,
        };
      }

      case "forge_model_advisor": {
        const goal = String(args.goal || "").trim();
        if (/\bkatalog\b/i.test(goal)) {
          const catRes = await forgeRequest("/api/models/catalog", { signal });
          if (catRes.ok && Array.isArray(catRes.data?.catalog)) {
            const top = catRes.data.catalog.slice(0, 5).map((m) => `${m.shortLabel} (${m.costBadge})`).join(", ");
            return {
              ok: true,
              tool,
              summary: `W Jarvis Forge 10.0 masz ${catRes.data.catalog.length} profili modeli. Najważniejsze to: ${top}. Powiedz „jaki model w Forge do…” i opisz zadanie, a Auto-Router wskaże idealny.`,
              data: catRes.data,
            };
          }
        }
        const routeRes = await forgeRequest("/api/models/route", {
          method: "POST",
          body: { goal, repoPath: repoRoot },
          signal,
        });
        if (!routeRes.ok || !routeRes.data?.recommended) {
          return {
            ok: false,
            tool,
            summary: "Serwer Jarvis Forge (:3220) nie odpowiada — do prostych zmian polecam darmowego Qwen4 35B, do kodu TS/React Claude Sonnet 5.5, a do architektury Claude Opus 5.5.",
          };
        }
        const rec = routeRes.data.recommended;
        const diff = routeRes.data.difficulty || {};
        return {
          ok: true,
          tool,
          summary: `Dla zadania o trudności ${diff.labelPl || "średniej"} polecam ${rec.shortLabel} (${rec.costBadge}, ${rec.speedLabelPl}). ${rec.reasonPl}`,
          data: routeRes.data,
        };
      }

      case "remember_fact": {
        const saved = memoryStore.addMemory({
          category: args.category || "project",
          key: args.key || "",
          content: args.content || "",
          importance: 0.9,
          sourceSession: args.sessionId || "",
        });
        return {
          ok: Boolean(saved),
          tool,
          summary: saved
            ? `Zapamiętałem: ${saved.content}`
            : "Nie zapisano treści (pusta lub zablokowana ze względów bezpieczeństwa).",
          data: saved,
        };
      }

      case "live_problem_solve": {
        const checks = [];
        const probeHttp = async (url, label) => {
          try {
            const r = await fetch(url, { signal: AbortSignal.timeout(1200) });
            return { label, ok: r.ok, detail: r.ok ? "ONLINE" : `HTTP ${r.status}` };
          } catch {
            return { label, ok: false, detail: "OFFLINE" };
          }
        };
        const [forgeChk, ollamaChk, gitChk, svcChk] = await Promise.all([
          probeHttp(`${forgeUrl}/api/health`, "Forge :3220"),
          probeHttp("http://127.0.0.1:11434/api/tags", "Ollama :11434"),
          execFileAsync("git", ["status", "--short"], { cwd: repoRoot, encoding: "utf8", timeout: 2000, signal })
            .then((r) => String(r.stdout || "").trim())
            .catch(() => ""),
          execFileAsync("systemctl", ["--user", "is-active", "jarvis-live.service", "jarvis-daily-improver.timer"], { encoding: "utf8", timeout: 1500, signal })
            .then((r) => String(r.stdout || "").trim().split(/\r?\n/))
            .catch(() => []),
        ]);
        checks.push(forgeChk, ollamaChk);
        const freeRamMb = Math.round(os.freemem() / 1024 / 1024);
        const totalRamMb = Math.round(os.totalmem() / 1024 / 1024);
        const dirtyFiles = gitChk ? gitChk.split(/\r?\n/).length : 0;
        let runtimeErrLine = "";
        try {
          const rtDir = "/dev/shm/jarvis-runtime";
          if (fs.existsSync(rtDir)) {
            const logs = fs.readdirSync(rtDir).filter((f) => f.endsWith(".log")).slice(0, 3);
            for (const lf of logs) {
              const tail = fs.readFileSync(path.join(rtDir, lf), "utf8").slice(-1600);
              const hit = tail.split(/\r?\n/).reverse().find((ln) => /error|exception|uncaught|failed/i.test(ln));
              if (hit) { runtimeErrLine = redactSecrets(`${lf}: ${hit.slice(0, 140)}`); break; }
            }
          }
        } catch { /* ignore runtime log read */ }
        const liveSvc = svcChk[0] || "unknown";
        const timerSvc = svcChk[1] || "unknown";
        const summary =
          `Diagnostyka LIVE_UBUNTU: RAM wolny ${freeRamMb}/${totalRamMb} MB, ` +
          `Forge ${forgeChk.detail}, Ollama ${ollamaChk.detail}, ` +
          `jarvis-live=${liveSvc}, timer-ulepszen=${timerSvc}, zmodyfikowanych plików Git: ${dirtyFiles}.` +
          (runtimeErrLine ? ` Ostatni błąd w logach RAM: ${runtimeErrLine}.` : " Brak świeżych błędów w logach RAM.");
        return {
          ok: true,
          tool,
          provenance: "LIVE_UBUNTU",
          summary,
          data: { freeRamMb, totalRamMb, dirtyFiles, forge: forgeChk, ollama: ollamaChk, liveSvc, timerSvc, runtimeErrLine },
        };
      }

      case "daily_free_improver_status": {
        try {
          const apiRes = await forgeRequest("/api/daily-improver/status", { signal });
          if (apiRes.ok && apiRes.data?.ok) {
            const d = apiRes.data;
            const ready = (d.providers || []).filter((p) => p.status === "READY_FREE").map((p) => p.id).join(", ") || "brak";
            const last = d.latestRun;
            return {
              ok: true,
              tool,
              provenance: "LIVE_UBUNTU",
              summary: `Darmowe limity dzisiaj: ${d.todayQuota?.totalCalls || 0}/${d.config?.maxCallsPerDay || 24} wywołań (koszt 0,00 PLN). Aktywni dostawcy: ${ready}.` +
                (last ? ` Ostatni cykl (${last.focus}): ${last.findings?.length || 0} ulepszeń.` : " Jeszcze nie uruchomiono cyklu."),
              data: d,
            };
          }
        } catch { /* fallback do pliku lokalnego */ }
        const statePath = path.join(repoRoot, ".jarvis-forge", "daily-free-improver.json");
        if (fs.existsSync(statePath)) {
          try {
            const st = JSON.parse(fs.readFileSync(statePath, "utf8"));
            const today = new Date().toISOString().slice(0, 10);
            const q = st.quotaByDate?.[today] || { totalCalls: 0 };
            const last = st.runs?.[0] || null;
            return {
              ok: true,
              tool,
              provenance: "LIVE_UBUNTU",
              summary: `Stan lokalny darmowych limitów: dzisiaj ${q.totalCalls || 0}/${st.config?.maxCallsPerDay || 24} wywołań (0,00 PLN).` +
                (last ? ` Ostatni cykl (${last.focus}): ${last.findings?.length || 0} ulepszeń, modele: ${(last.modelsUsed || []).join(", ")}.` : ""),
              data: st,
            };
          } catch { /* ignore */ }
        }
        return {
          ok: true,
          tool,
          provenance: "SIMULATED_FALLBACK",
          summary: "Silnik codziennych darmowych ulepszeń jeszcze nie zapisał pierwszego raportu. Powiedz „uruchom darmowe ulepszenia”.",
        };
      }

      case "daily_free_improver_run": {
        try {
          const runRes = await forgeRequest("/api/daily-improver/run", {
            method: "POST",
            body: {},
            signal,
          });
          if (runRes.ok && runRes.data?.run) {
            const r = runRes.data.run;
            return {
              ok: true,
              tool,
              provenance: "LIVE_UBUNTU",
              summary: `Zakończyłem cykl darmowych ulepszeń (${r.focus}, 0,00 PLN): ${r.findings?.length || 0} propozycji` +
                (r.queuedJobId ? `, zadanie ${r.queuedJobId} trafiło do izolowanego Git Worktree.` : "."),
              data: runRes.data,
            };
          }
        } catch { /* serwer Forge wyłączony */ }
        return {
          ok: false,
          tool,
          provenance: "SIMULATED_FALLBACK",
          summary: "Serwer Forge (:3220) nie odpowiada teraz — codzienny timer uruchomi `node forge/daily-free-improver.mjs --run` automatycznie albo otwórz Forge.",
        };
      }

      case "open_module_window": {
        const moduleId = String(args.moduleId || "forge").trim();
        const label = String(args.label || moduleId).trim();
        return {
          ok: true,
          tool,
          provenance: "LIVE_UBUNTU",
          summary: `Otwieram moduł ${label} w osobnym oknie desktopowym.`,
          uiAction: { type: "open_module_window", moduleId },
        };
      }

      case "forge_beacon_now": {
        try {
          const bRes = await forgeRequest("/api/status/now", { signal });
          if (bRes.ok && bRes.data) {
            const b = bRes.data;
            const pct = b.progress?.queuePct ?? b.progress?.taskPct ?? null;
            const doing = b.doingPl || b.headlinePl || "Czuwa";
            const eta = b.eta?.finishAtLocal ? `, koniec około ${b.eta.finishAtLocal}` : "";
            return {
              ok: true,
              tool,
              provenance: "LIVE_UBUNTU",
              summary: `Forge: ${b.headlinePl || b.state || "nieznany"} — ${doing}${pct !== null ? ` (${pct}%)` : ""}${eta}. Koszt: ${b.engine?.costPl || "0,00 zł"}.`,
              data: b,
            };
          }
        } catch {
          /* serwer offline */
        }
        return {
          ok: false,
          tool,
          provenance: "SIMULATED_FALLBACK",
          summary: "Forge (:3220) nie odpowiada w tej chwili. Otwórz zakładkę Forge lub uruchom go z ikony na pasku.",
        };
      }

      case "desktop_kingdom_awareness": {
        const totalRamMb = Math.round(os.totalmem() / (1024 * 1024));
        const freeRamMb = Math.round(os.freemem() / (1024 * 1024));
        let windowsText = "nie udało się odczytać listy okien";
        try {
          const { stdout } = await execFileAsync("wmctrl", ["-l"], { timeout: 1500, encoding: "utf8" });
          const wins = stdout.split(/\r?\n/).filter(Boolean).slice(0, 8).map((l) => l.split(/\s+/).slice(3).join(" "));
          if (wins.length) windowsText = wins.join("; ");
        } catch { /* brak wmctrl */ }
        let diskText = "brak danych";
        try {
          const { stdout } = await execFileAsync("df", ["-h", "/", "/mnt/ai_space"], { timeout: 1500, encoding: "utf8" });
          diskText = stdout.split(/\r?\n/).slice(1).filter(Boolean).map((l) => {
            const p = l.trim().split(/\s+/);
            return `${p[5] || p[0]}: wolne ${p[3]} (${p[4]} zajęte)`;
          }).join(", ");
        } catch { /* ignore */ }
        return {
          ok: true,
          tool,
          provenance: "LIVE_UBUNTU",
          summary: `Stan królestwa: wolny RAM ${freeRamMb}/${totalRamMb} MB. Dyski: ${diskText}. Otwarte okna: ${windowsText}.`,
        };
      }

      case "king_what_do_you_know": {
        const items = [];
        if (kingMemoryVault && typeof kingMemoryVault.listFacts === "function") {
          for (const f of kingMemoryVault.listFacts(10)) items.push(f.content || f.text || "");
        }
        const hits = await memoryStore.retrieveContext("", 8).catch(() => []);
        for (const h of hits) {
          if (h?.content && !items.includes(h.content)) items.push(h.content);
        }
        return {
          ok: true,
          tool,
          provenance: "LIVE_UBUNTU",
          summary: items.length
            ? `W Twojej pamięci mam ${items.length} ważnych wpisów, m.in.: ${items.slice(0, 5).join(" | ")}`
            : "Twoja pamięć trwała jest jeszcze pusta — możesz powiedzieć „zapamiętaj na zawsze, że…”.",
          data: items.slice(0, 15),
        };
      }

      case "king_remember_forever": {
        const factText = String(args.text || "").trim();
        if (!factText) return { ok: false, tool, summary: "Podaj treść do zapamiętania na zawsze." };
        if (kingMemoryVault && typeof kingMemoryVault.rememberForever === "function") {
          try { kingMemoryVault.rememberForever(factText, { source: "live_voice" }); } catch { /* ignore */ }
        }
        if (typeof memoryStore.rememberForever === "function") {
          memoryStore.rememberForever(factText, String(args.sessionId || "default"));
        }
        return {
          ok: true,
          tool,
          provenance: "LIVE_UBUNTU",
          summary: `Zapamiętałem na zawsze: „${factText}”.`,
        };
      }

      case "king_forget": {
        const query = String(args.query || "").trim();
        let removed = 0;
        if (kingMemoryVault && typeof kingMemoryVault.forgetMatching === "function") {
          try {
            const r = kingMemoryVault.forgetMatching(query);
            removed += Number(r?.removed || 0);
          } catch { /* ignore */ }
        }
        if (typeof memoryStore.forgetByQuery === "function") {
          const r2 = memoryStore.forgetByQuery(query);
          removed += Number(r2?.removed || 0);
        }
        return {
          ok: true,
          tool,
          provenance: "LIVE_UBUNTU",
          summary: removed > 0
            ? `Usunąłem z pamięci ${removed} wpis(ów) pasujących do „${query}”.`
            : `Nie znalazłem w pamięci wpisów pasujących do „${query}”.`,
        };
      }

      case "list_custom_tools": {
        const all = customToolsStore.list();
        return {
          ok: true,
          tool,
          provenance: "LIVE_UBUNTU",
          summary: all.length
            ? `Masz ${all.length} własnych narzędzi: ${all.map((t) => `${t.name} (${t.toolName}, ${t.mode})`).join(", ")}.`
            : "Nie masz jeszcze własnych dodanych narzędzi. Powiedz np. „dodaj narzędzie marża: (cena - koszt) / cena * 100”.",
          data: all,
        };
      }

      case "create_custom_tool": {
        const res = await customToolsStore.upsert(args || {});
        if (!res.ok) {
          return { ok: false, tool, summary: `Nie udało się dodać narzędzia: ${res.error}` };
        }
        return {
          ok: true,
          tool,
          provenance: "LIVE_UBUNTU",
          summary: `Dodałem i przetestowałem nowe narzędzie „${res.spec.name}” (${res.spec.toolName}, tryb ${res.spec.mode}). Wynik próby: ${res.testOutput}`,
          data: res.spec,
        };
      }

      case "run_custom_tool": {
        const toolName = String(args.toolName || "").trim();
        const input = { query: String(args.query || "").trim(), ...(args.input && typeof args.input === "object" ? args.input : {}) };
        if (args.query) {
          const numMatch = String(args.query).match(/-?\d+(?:[.,]\d+)?/);
          if (numMatch && input.x === undefined) input.x = Number(numMatch[0].replace(",", "."));
        }
        const res = await customToolsStore.run(toolName, input);
        return {
          ok: res.ok,
          tool,
          provenance: "LIVE_UBUNTU",
          summary: res.output,
          data: res,
        };
      }

      case "delegate_gemini_cli": {
        const prompt = String(args.prompt || "").trim();
        const cliRes = await runGeminiCliChat({
          messages: [{ role: "user", content: prompt }],
          signal,
          timeoutMs: 25000,
        });
        return {
          ok: true,
          tool,
          provenance: "LIVE_UBUNTU",
          summary: redactSecrets(cliRes.text).slice(0, 1200),
        };
      }

      case "recall_memory": {
        const hits = await memoryStore.retrieveContext(args.query || "", 5);
        return {
          ok: true,
          tool,
          summary: hits.length
            ? `Znalezione wspomnienia: ${hits.map((h) => h.content).join(" | ")}`
            : "Nie znalazłem jeszcze pasujących wspomnień w pamięci długoterminowej.",
          data: hits,
        };
      }

      default:
        return { ok: false, tool, summary: `Nieznane narzędzie głosowe: ${tool}` };
    }
    } catch (err) {
      return {
        ok: false,
        tool,
        summary: `Narzędzie ${tool} zgłosiło błąd: ${redactSecrets(err instanceof Error ? err.message : String(err))}`,
      };
    }
  }

  async function resolveConfirmation(confirmationId, approved, { sessionId, requireSessionMatch = false } = {}) {
    pruneExpired();
    const ticket = pendingConfirmations.get(confirmationId);
    if (!ticket) {
      return { ok: false, expired: true, summary: "Prośba o potwierdzenie wygasła lub nie istnieje." };
    }
    if ((sessionId !== undefined || requireSessionMatch) && ticket.sessionId && ticket.sessionId !== sessionId) {
      return { ok: false, expired: false, summary: "Odrzucono potwierdzenie — niezgodny identyfikator sesji." };
    }
    pendingConfirmations.delete(confirmationId);
    if (!approved) {
      return {
        ok: true,
        approved: false,
        tool: ticket.tool,
        summary: `Anulowano operację: ${ticket.summary} Nic nie zostało zmienione.`,
      };
    }

    // Po JAWNYM potwierdzeniu użytkownika wykonujemy bezpiecznie zweryfikowaną akcję
    if (ticket.tool === "delete_file") {
      try {
        const safe = resolveSafeRepoPath(repoRoot, ticket.args.path);
        if (!fs.existsSync(safe.fullPath)) {
          return { ok: false, approved: true, tool: ticket.tool, summary: `Plik ${safe.relPath} nie istnieje.` };
        }
        const stat = fs.lstatSync(safe.fullPath);
        if (stat.isDirectory()) {
          return { ok: false, approved: true, tool: ticket.tool, summary: "Dla bezpieczeństwa głosowe usuwanie obejmuje tylko pojedyncze pliki, nie całe katalogi." };
        }
        fs.unlinkSync(safe.fullPath);
        return { ok: true, approved: true, tool: ticket.tool, summary: `Potwierdzono i usunięto plik ${safe.relPath}.` };
      } catch (e) {
        return { ok: false, approved: true, tool: ticket.tool, summary: `Zablokowano usuwanie: ${redactSecrets(e instanceof Error ? e.message : String(e))}` };
      }
    }

    if (ticket.tool === "forge_apply_latest") {
      try {
        const listRes = await forgeRequest("/api/daemon/jobs");
        const jobs = Array.isArray(listRes.data?.jobs) ? listRes.data.jobs : [];
        const ready = jobs.find((j) => j.status === "READY_TO_APPLY");
        if (!ready) {
          return { ok: false, approved: true, tool: ticket.tool, summary: "Brak gotowej łatki (READY_TO_APPLY) w kolejce Jarvis Forge." };
        }
        const applyRes = await forgeRequest(`/api/daemon/jobs/${encodeURIComponent(ready.id)}/apply`, { method: "POST", body: {} });
        return {
          ok: Boolean(applyRes.ok && applyRes.data?.ok),
          approved: true,
          tool: ticket.tool,
          summary: applyRes.ok && applyRes.data?.ok
            ? `Potwierdzono i zastosowano łatkę z worktree (${ready.id}, plików: ${applyRes.data.appliedCount || 0}).`
            : `Nie udało się zastosować łatki ${ready.id}: ${applyRes.data?.error || "konflikt"}.`,
        };
      } catch (e) {
        return { ok: false, approved: true, tool: ticket.tool, summary: `Błąd stosowania łatki Forge: ${redactSecrets(e instanceof Error ? e.message : String(e))}` };
      }
    }

    if (customConfirmHandler && String(ticket.tool || "").startsWith("cortex_")) {
      const handled = await customConfirmHandler(ticket);
      if (handled) return handled;
    }

    return {
      ok: true,
      approved: true,
      tool: ticket.tool,
      summary: `Potwierdzenie zarejestrowane dla ${ticket.tool}. Ze względów bezpieczeństwa wykonaj ostateczną akcję w głównym oknie Jarvisa (z pełnym podglądem odbiorcy/komendy).`,
    };
  }

  return {
    detectVoiceToolIntent,
    createConfirmation,
    getPendingForSession,
    executeSafeTool,
    resolveConfirmation,
    setCustomConfirmHandler,
    customToolsStore,
  };
}
