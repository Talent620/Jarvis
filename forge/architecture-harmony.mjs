/**
 * JARVIS FORGE 14.0 — Silnik Harmonii Architektonicznej („Po Co i Z Czym”),
 * Deterministyczna Bramka Anty-Slop, Obserwator z Boku oraz Hot-Sync do żywego JARVIS-a.
 *
 * Zapobiega ślepemu „klepaniu kodu”:
 * 1. Zanim model dotknie pliku, otrzymuje zwięzłą kartę celu: PO CO ten moduł istnieje,
 *    Z CZYM się łączy (kto go wywołuje, z czego korzysta, jakie eksporty musi zachować)
 *    oraz jakie wewnętrzne niezmienniki go obowiązują.
 * 2. Przed zatwierdzeniem commita Bramka Harmonii odrzuca:
 *    - osierocone pliki spoza kontraktu zadania (`targetFiles` / `verifyTestFile`),
 *    - usunięcie publicznych eksportów (`export function/const/class/type/interface`),
 *    - powielone gałęzie regex (`a|a` / copy-paste slop),
 *    - martwe polskie ogonki na zmiennej `f` po `foldBasicPl()` w `localToolCommands.ts`,
 *    - niepodpięte w `src/App.tsx` typy `ui_command`.
 * 3. Obserwator z Boku skanuje realne diffy i niespójności międzymodułowe dla Nadzorcy.
 * 4. Hot-Sync (single-flight `vite build`) aktualizuje `dist/` po każdym commicie dotykającym UI/runtime.
 */
import fs from "node:fs";
import path from "node:path";
import { execFile, execFileSync } from "node:child_process";
import { atomicWriteFile, redactDeep, sanitizeChildEnv } from "./security.mjs";
import { resolveFastLocalBin } from "./self-heal-watchdog.mjs";

const SUBSYSTEM_ATLAS = [
  {
    match: /^src\/lib\/localToolCommands\.ts$/,
    subsystemPl: "Parser Lokalnych Komend Głosowych (0 ms)",
    purposePl: "Przekształca polskie wypowiedzi użytkownika (po STT/Whisper) w bezpieczne akcje lokalne bez czekania na model w chmurze.",
    invariantsPl: [
      "Zmienna `f` jest już po `foldBasicPl(raw)` — nie zawiera polskich znaków diakrytycznych; każdy regex na `f` zapisuj w czystym ASCII.",
      "Każdy nowy typ zwracany jako `{ name: \"ui_command\", input: { type: \"...\" } }` musi mieć odpowiadającą gałąź `uiAct.type === \"...\"` w `src/App.tsx`.",
      "Priorytetowe komendy wyciszenia głosu (`voice_stop`) muszą działać przed filtrami negacji i nie uruchamiać odczytu TTS potwierdzenia.",
      "Unikaj duplikowania alternacji w regexach (`a|a`) i sprawdzaj kolejność reguł od najbardziej szczegółowych do ogólnych.",
    ],
  },
  {
    match: /^src\/lib\/errorDoctor\.ts$/,
    subsystemPl: "Diagnosta Błędów i Samonaprawa (ErrorDoctor)",
    purposePl: "Tłumaczy surowe błędy HTTP/systemowe na krótkie, zrozumiałe polskie diagnozy z konkretną akcją naprawczą.",
    invariantsPl: [
      "Diagnoza nigdy nie może ujawniać surowych tokenów ani kluczy API w treści komunikatu.",
      "Komunikaty błędów pisz po polsku, spójnie z kodami routerów (`401/402/403/404/410/429/503`).",
    ],
  },
  {
    match: /^src\/lib\/liveConversationIntelligence\.ts$/,
    subsystemPl: "Inteligencja Rozmowy na Żywo (Cinema-Duplex)",
    purposePl: "Zarządza rytmem rozmowy głosowej (Semantic EOT, backchannel vs barge-in, kształtowanie polskiego tekstu dla TTS i Reżyser Dialogu).",
    invariantsPl: [
      "Krótkie przytaknięcia (`mhm`, `ok`, `jasne`) nie mogą ucinać wypowiedzi AI — tylko twarde `stop`/`czekaj`/`cofnij`.",
      "Tekst przekazywany do syntezy mowy nie może literować bloków kodu ani surowego markdown.",
    ],
  },
  {
    match: /^src\/lib\/forgeClient\.ts$/,
    subsystemPl: "Klient API JARVIS Forge",
    purposePl: "Typowany most łączący interfejs React z lokalnym demonem Forge (`127.0.0.1:3220`).",
    invariantsPl: [
      "Typy TS muszą odpowiadać dokładnie kontraktom JSON zwracanym przez `forge/server.mjs`.",
      "W trybie `zero_cost` nie wolno dołączać płatnych kluczy (`anthropic`, `modal`).",
    ],
  },
  {
    match: /^src\/components\/forge\//,
    subsystemPl: "Interfejs Roboczy JARVIS Forge (Sovereign Matrix UI)",
    purposePl: "Prezentuje czytelny kokpit sterowania, radar na żywo, diff zmian i historię bez szukania po zakładkach.",
    invariantsPl: [
      "100% ES2019 (zero lookbehind, unicode property escape, `.replaceAll`, `.at` nawet w komentarzach) oraz Zero-Blur CSS.",
      "Zachowaj istniejące atrybuty `data-testid` i czytelne polskie etykiety dostępności `aria-label`.",
    ],
  },
  {
    match: /^src\/App\.tsx$/,
    subsystemPl: "Główna Powłoka Aplikacji JARVIS",
    purposePl: "Spina wszystkie moduły UI, obsługę `ui_command`, rozmowę Live, narzędzia i gorące ładowanie ulepszeń.",
    invariantsPl: [
      "Utrzymuj spójność gałęzi `uiAct.type` z `src/lib/localToolCommands.ts`.",
      "Nie dodawaj ciężkich statycznych importów rozpychających startowy bundle — preferuj dynamiczne `import()`.",
    ],
  },
  {
    match: /^forge\/security\.mjs$/,
    subsystemPl: "Strażnik Bezpieczeństwa Forge (Redakcja & CaMeL)",
    purposePl: "Gwarantuje brak wycieków sekretów w logach/stanie oraz izolację środowiska podprocesów.",
    invariantsPl: [
      "Każdy nowy wzorzec klucza lub sanityzator musi być odporny na obiekty cykliczne, null i bardzo długie linie.",
      "Wszystkie zapisy wrażliwego stanu muszą być atomowe z uprawnieniami `0600`.",
    ],
  },
  {
    match: /^forge\/model-catalog-router\.mjs$/,
    subsystemPl: "Router Złożoności i Katalog Modeli Forge",
    purposePl: "Dobiera najodpowiedniejszy model i silnik do trudności zadania z twardym poszanowaniem budżetu `0,00 PLN`.",
    invariantsPl: [
      "Każdy wpis katalogu musi mieć niepuste polskie opisy (`bestForPl`, `avoidWhenPl`, `costBadge`, `speedLabelPl`) i istniejący `engine`.",
      "Przy `preferZeroCost: true` nigdy nie zwracaj płatnego API.",
    ],
  },
  {
    match: /^forge\/coding-knowledge\.mjs$/,
    subsystemPl: "Inżynierska Baza Wiedzy Offline (0 tokenów)",
    purposePl: "Dostarcza darmowym modelom skondensowane reguły inżynieryjne projektu (ES2019, Zero-Blur, Ubuntu, Git worktree) bez zużywania limitów API.",
    invariantsPl: [
      "Zero sekretów, zero odwołań do wycofanych usług (np. GitHub Models po VII 2026) i czyste UTF-8.",
    ],
  },
  {
    match: /^forge\//,
    subsystemPl: "Rdzeń Silnika Autonomicznego JARVIS Forge",
    purposePl: "Orkiestruje izolowaną pracę w `git worktree`, pamięć kognitywną, weryfikację i samonaprawę.",
    invariantsPl: [
      "Wszystkie podprocesy uruchamiaj z `shell: false` i `sanitizeChildEnv(process.env)`.",
      "Nie łam granicy pakowania `app.asar` vs `extraResources/laptop-bridge`.",
    ],
  },
  {
    match: /^tests\//,
    subsystemPl: "Zestaw Testów Regresyjnych i Kontraktowych",
    purposePl: "Chroni spójność zachowania modułów przed cichymi regresjami w pracy autonomicznej 24/7.",
    invariantsPl: [
      "Dopisywaj nowe przypadki `it(...)` bezpośrednio do wskazanego pliku testowego zamiast tworzyć osierocone pliki.",
      "Nigdy nie usuwaj ani nie osłabiaj istniejących asercji (`.skip`, trywialne `expect(true).toBe(true)`).",
    ],
  },
];

const GRAPH_CACHE = new Map(); // repoRoot -> { at, filesByRel, callersByRel }
const GRAPH_CACHE_TTL_MS = 45_000;

function normalizeRel(p) {
  return String(p || "").replace(/\\/g, "/").replace(/^\.\//, "").trim();
}

function getAtlasEntry(relPath) {
  const norm = normalizeRel(relPath);
  for (const entry of SUBSYSTEM_ATLAS) {
    if (entry.match.test(norm)) return entry;
  }
  return {
    subsystemPl: "Moduł Systemu JARVIS",
    purposePl: "Wspiera bieżący ekosystem aplikacji przy zachowaniu spójnych kontraktów i minimalnego ryzyka zmian.",
    invariantsPl: [
      "Wprowadzaj minimalny chirurgiczny diff w granicach docelowych plików.",
      "Zachowaj zgodność ES2019 w `src/`, Zero-Blur w CSS i brak wycieków sekretów.",
    ],
  };
}

function extractExportsFromCode(content) {
  const names = new Set();
  const text = String(content || "");
  const re = /^\s*export\s+(?:default\s+)?(?:async\s+)?(?:function\*?|class|const|let|var|interface|type|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm;
  let m;
  while ((m = re.exec(text)) !== null) {
    names.add(m[1]);
  }
  return [...names];
}

function extractLocalImportsFromCode(content) {
  const out = [];
  const text = String(content || "");
  const re = /\bfrom\s+["'](\.[^"']+)["']|\bimport\(\s*["'](\.[^"']+)["']\s*\)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const spec = m[1] || m[2];
    if (spec && !out.includes(spec)) out.push(spec);
  }
  return out;
}

function resolveImportTarget(fromRel, spec, existingSet) {
  const baseDir = path.posix.dirname(fromRel);
  const raw = path.posix.normalize(path.posix.join(baseDir, spec));
  const cands = [
    raw,
    `${raw}.ts`, `${raw}.tsx`, `${raw}.js`, `${raw}.mjs`, `${raw}.cjs`,
    `${raw}/index.ts`, `${raw}/index.tsx`, `${raw}/index.js`, `${raw}/index.mjs`,
  ];
  if (raw.endsWith(".js")) {
    cands.unshift(raw.slice(0, -3) + ".ts", raw.slice(0, -3) + ".tsx");
  }
  for (const c of cands) {
    if (existingSet.has(c)) return c;
  }
  return null;
}

function walkSourceFiles(root, relDir, out = [], depth = 0) {
  if (depth > 4) return out;
  const absDir = path.join(root, relDir);
  if (!fs.existsSync(absDir)) return out;
  let entries;
  try {
    entries = fs.readdirSync(absDir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const ent of entries) {
    if (ent.name.startsWith(".") || ent.name === "node_modules" || ent.name === "dist") continue;
    const rel = path.posix.join(relDir.replace(/\\/g, "/"), ent.name);
    if (ent.isDirectory()) {
      walkSourceFiles(root, rel, out, depth + 1);
    } else if (/\.(?:ts|tsx|mjs|js)$/.test(ent.name)) {
      out.push(rel);
    }
  }
  return out;
}

function buildQuickDependencyGraph(repoRoot) {
  const root = path.resolve(repoRoot || process.cwd());
  const cached = GRAPH_CACHE.get(root);
  if (cached && Date.now() - cached.at < GRAPH_CACHE_TTL_MS) return cached;

  const fileList = [
    ...walkSourceFiles(root, "src"),
    ...walkSourceFiles(root, "forge"),
    ...walkSourceFiles(root, "tests"),
  ];
  const fileSet = new Set(fileList);
  const depsByRel = new Map();
  const callersByRel = new Map();

  for (const rel of fileList) {
    const abs = path.join(root, rel);
    let txt = "";
    try {
      const st = fs.statSync(abs);
      if (st.size > 350_000) continue;
      txt = fs.readFileSync(abs, "utf8");
    } catch {
      continue;
    }
    const specs = extractLocalImportsFromCode(txt);
    const resolved = [];
    for (const spec of specs) {
      const target = resolveImportTarget(rel, spec, fileSet);
      if (target && !resolved.includes(target)) {
        resolved.push(target);
        if (!callersByRel.has(target)) callersByRel.set(target, []);
        const list = callersByRel.get(target);
        if (!list.includes(rel)) list.push(rel);
      }
    }
    depsByRel.set(rel, resolved);
  }

  const snap = { at: Date.now(), depsByRel, callersByRel };
  GRAPH_CACHE.set(root, snap);
  return snap;
}

/**
 * Synteza myślenia celowościowego: PO CO istnieje dany moduł, Z CZYM się łączy
 * oraz jakie niezmienniki architektoniczne muszą zostać zachowane.
 */
export function analyzeModulePurposeAndFit({ repoRoot, targetFiles = [], title = "", goal = "" }) {
  const root = path.resolve(repoRoot || process.cwd());
  const targets = (Array.isArray(targetFiles) ? targetFiles : []).map(normalizeRel).filter(Boolean);
  const primary = targets.find((p) => !p.startsWith("tests/")) || targets[0] || "";
  const atlas = getAtlasEntry(primary);

  const graph = buildQuickDependencyGraph(root);
  const callers = [];
  const dependencies = [];
  const exportedSymbols = [];

  for (const rel of targets.slice(0, 4)) {
    for (const c of (graph.callersByRel.get(rel) || [])) {
      if (!callers.includes(c) && !targets.includes(c)) callers.push(c);
    }
    for (const d of (graph.depsByRel.get(rel) || [])) {
      if (!dependencies.includes(d) && !targets.includes(d)) dependencies.push(d);
    }
    const abs = path.join(root, rel);
    if (fs.existsSync(abs) && !rel.startsWith("tests/")) {
      try {
        const txt = fs.readFileSync(abs, "utf8");
        for (const sym of extractExportsFromCode(txt)) {
          if (!exportedSymbols.includes(sym)) exportedSymbols.push(sym);
        }
      } catch { /* ignore */ }
    }
  }

  const cleanCallers = callers.slice(0, 8);
  const cleanDeps = dependencies.slice(0, 8);
  const cleanExports = exportedSymbols.slice(0, 12);
  const invariantsPl = [...atlas.invariantsPl];
  if (primary === "src/lib/localToolCommands.ts") {
    invariantsPl.push("Nie twórz nowego osobnego pliku testowego — nowe przypadki `it(...)` dopisz do `tests/localToolCommands.punctuation.test.ts`.");
  }

  const whyThisTaskPl = title
    ? `Udoskonalenie „${title}” wzmacnia podsystem „${atlas.subsystemPl}” bez naruszania jego konsumentów.`
    : String(goal || "").slice(0, 180);

  const harmonyRationale = {
    primaryFile: primary,
    subsystemPl: atlas.subsystemPl,
    purposePl: atlas.purposePl,
    whyThisTaskPl,
    callers: cleanCallers,
    dependencies: cleanDeps,
    exportedSymbols: cleanExports,
    invariantsPl,
  };

  const briefLines = [
    "[KARTA HARMONII ARCHITEKTONICZNEJ — MYŚL PO CO I Z CZYM PRACUJESZ]",
    `1. PO CO (${atlas.subsystemPl}): ${atlas.purposePl}`,
    `   Cel tego zadania: ${whyThisTaskPl}`,
    `2. Z CZYM SIĘ ŁĄCZY:`,
    `   • Wywołują ten moduł (konsumenci): ${cleanCallers.length ? cleanCallers.join(", ") : "brak zewnętrznych importerów bezpośrednich"}`,
    `   • Zależności modułu: ${cleanDeps.length ? cleanDeps.join(", ") : "moduł samodzielny / tylko stdlib"}`,
    cleanExports.length ? `   • Eksportowane kontrakty (NIE usuwaj ani nie zmieniaj sygnatur): ${cleanExports.join(", ")}` : "",
    `3. WEWNĘTRZNE NIEZMIENNIKI I ANTY-SLOP:`,
    ...invariantsPl.map((inv) => `   - ${inv}`),
    `   - ZAKAZ tworzenia nowych plików spoza listy targetFiles/verifyTestFile. Wykorzystuj istniejące helpery i testy.`,
    "[KONIEC KARTY HARMONII]",
  ].filter(Boolean);

  return {
    harmonyRationale,
    harmonyBriefPrompt: briefLines.join("\n"),
  };
}

/**
 * Wykryj zduplikowane alternacje w pojedynczym literału regex `(?:a|b|a)` lub `a|a`
 * (np. słynny błąd `menedzer\s+okien|menedżer\s+okien` ×9).
 */
export function findDuplicateRegexAlternations(lineText) {
  const duplicates = [];
  const line = String(lineText || "");
  if (!line.includes("|") || !line.includes("/")) return duplicates;
  // Wyłuskaj grupy alternacji wewnątrz `(?:...)` lub `(...)` na liniach z regexem
  const groupRe = /\((?:\?:)?([^()]{4,600})\)/g;
  let m;
  while ((m = groupRe.exec(line)) !== null) {
    const body = m[1];
    if (!body.includes("|")) continue;
    const parts = body.split("|").map((p) => p.trim()).filter((p) => p.length >= 2);
    const seen = new Set();
    for (const part of parts) {
      if (seen.has(part)) {
        if (!duplicates.includes(part)) duplicates.push(part);
      } else {
        seen.add(part);
      }
    }
  }
  return duplicates;
}

function extractUiCommandTypes(sourceText) {
  const types = new Set();
  const re = /name:\s*["']ui_command["']\s*,\s*input:\s*\{\s*type:\s*["']([^"']+)["']/g;
  let m;
  while ((m = re.exec(String(sourceText || ""))) !== null) {
    types.add(m[1]);
  }
  return [...types];
}

function extractAppUiHandlers(appText) {
  const handlers = new Set();
  const re = /uiAct\.type\s*===\s*["']([^"']+)["']/g;
  let m;
  while ((m = re.exec(String(appText || ""))) !== null) {
    handlers.add(m[1]);
  }
  return handlers;
}

function readAddedLinesFromWorktree(worktreePath, relPath) {
  try {
    const diff = execFileSync("git", ["diff", "-U0", "--no-color", "--", relPath], {
      cwd: worktreePath,
      env: sanitizeChildEnv(process.env),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 8000,
    });
    return diff
      .split(/\r?\n/)
      .filter((l) => l.startsWith("+") && !l.startsWith("+++"))
      .map((l) => l.slice(1));
  } catch {
    return [];
  }
}

/**
 * Deterministyczna Bramka Harmonii i Anty-Slopu uruchamiana przed zatwierdzeniem commita.
 */
export function validateArchitecturalHarmony({ repoRoot, worktreePath, changedFiles = [], task = null }) {
  const root = path.resolve(repoRoot || worktreePath || process.cwd());
  const wt = path.resolve(worktreePath || root);
  const violations = [];

  const allowedSet = new Set(
    [
      ...(Array.isArray(task?.targetFiles) ? task.targetFiles : []),
      task?.verifyTestFile || "",
    ]
      .map(normalizeRel)
      .filter(Boolean),
  );

  for (const entry of changedFiles) {
    const rel = normalizeRel(typeof entry === "string" ? entry : entry?.path || "");
    const action = typeof entry === "object" && entry?.action ? entry.action : "modified";
    if (!rel) continue;

    // 1. Brak osieroconych plików spoza kontraktu zadania
    if (action === "created" && allowedSet.size > 0 && !allowedSet.has(rel)) {
      violations.push({
        rule: "no_orphan_files",
        file: rel,
        detail: `Utworzono osierocony plik "${rel}" spoza listy targetFiles/verifyTestFile (${[...allowedSet].join(", ")}). Dopisz zmianę/test bezpośrednio we wskazanym pliku!`,
      });
      continue;
    }

    if (action === "deleted") continue;
    const wtAbs = path.join(wt, rel);
    if (!fs.existsSync(wtAbs)) continue;
    let afterText = "";
    try {
      const st = fs.statSync(wtAbs);
      if (!st.isFile() || st.size > 1_000_000) continue;
      afterText = fs.readFileSync(wtAbs, "utf8");
    } catch {
      continue;
    }

    // 2. Zachowanie eksportowanych kontraktów w istniejących plikach źródłowych
    const rootAbs = path.join(root, rel);
    if (!rel.startsWith("tests/") && /\.(?:ts|tsx|mjs|js)$/.test(rel) && fs.existsSync(rootAbs)) {
      try {
        const beforeText = fs.readFileSync(rootAbs, "utf8");
        const beforeExports = extractExportsFromCode(beforeText);
        const afterExportsSet = new Set(extractExportsFromCode(afterText));
        const removed = beforeExports.filter((sym) => !afterExportsSet.has(sym));
        if (removed.length > 0) {
          violations.push({
            rule: "preserve_exports",
            file: rel,
            detail: `Usunięto istniejące eksportowane symbole: ${removed.join(", ")}. Inne moduły mogą z nich korzystać.`,
          });
        }
      } catch { /* ignore */ }
    }

    // 3. Detektor powielonych gałęzi regex (copy-paste slop) w nowo dodanych liniach
    if (/\.(?:ts|tsx|mjs|js)$/.test(rel)) {
      const addedLines = action === "created" ? afterText.split(/\r?\n/) : readAddedLinesFromWorktree(wt, rel);
      for (const ln of addedLines) {
        const dups = findDuplicateRegexAlternations(ln);
        if (dups.length > 0) {
          violations.push({
            rule: "no_regex_slop",
            file: rel,
            detail: `Powielona gałąź w wyrażeniu regularnym (${dups.slice(0, 3).join(", ")}). Usuń duplikaty i utrzymaj czysty wzorzec.`,
          });
          break;
        }
        // 4. Detektor martwych polskich ogonków na zmiennej `f` po foldBasicPl()
        if (rel === "src/lib/localToolCommands.ts" && /\.(?:test|exec)\(\s*f\s*\)/.test(ln)) {
          if (/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/.test(ln)) {
            violations.push({
              rule: "no_folded_diacritics",
              file: rel,
              detail: "Zmienna `f` jest już po `foldBasicPl()` (bez polskich ogonków) — zapisz wzorzec w czystym ASCII bez znaków ąćęłńóśźż.",
            });
            break;
          }
        }
      }
    }

    // 5. Spójność kontraktu `ui_command` pomiędzy localToolCommands.ts a App.tsx
    if (rel === "src/lib/localToolCommands.ts") {
      const appPath = fs.existsSync(path.join(wt, "src/App.tsx"))
        ? path.join(wt, "src/App.tsx")
        : path.join(root, "src/App.tsx");
      if (fs.existsSync(appPath)) {
        try {
          const appHandlers = extractAppUiHandlers(fs.readFileSync(appPath, "utf8"));
          const emittedTypes = extractUiCommandTypes(afterText);
          const missing = emittedTypes.filter((t) => !appHandlers.has(t));
          if (missing.length > 0) {
            violations.push({
              rule: "ui_command_wired",
              file: rel,
              detail: `Nieobsłużony w src/App.tsx typ ui_command: ${missing.join(", ")}. Każda nowa komenda UI musi mieć handler w src/App.tsx.`,
            });
          }
        } catch { /* ignore */ }
      }
    }
  }

  return {
    ok: violations.length === 0,
    violations,
  };
}

/**
 * Obserwator z Boku: skanuje spójność całego systemu oraz rzeczywiste diffy
 * ostatnich 3 commitów autonomicznych, aby Nadzorca oceniał PRAWDZIWY kod.
 */
export function scanLateralSystemObservations(repoRoot, memory = null) {
  const root = path.resolve(repoRoot || process.cwd());
  const findings = [];

  // 1. Parzystość kontraktów localToolCommands.ts <-> App.tsx
  const ltcPath = path.join(root, "src/lib/localToolCommands.ts");
  const appPath = path.join(root, "src/App.tsx");
  if (fs.existsSync(ltcPath) && fs.existsSync(appPath)) {
    try {
      const ltcText = fs.readFileSync(ltcPath, "utf8");
      const appText = fs.readFileSync(appPath, "utf8");
      const emitted = extractUiCommandTypes(ltcText);
      const handlers = extractAppUiHandlers(appText);
      const missing = emitted.filter((t) => !handlers.has(t));
      if (missing.length > 0) {
        findings.push(`Rozjazd kontraktów ui_command: w src/App.tsx brakuje obsługi dla [${missing.join(", ")}].`);
      }
      // Skan na duplikaty regex i ogonki na `f`
      const ltcLines = ltcText.split(/\r?\n/);
      let dupLine = 0;
      let diacriticLine = 0;
      for (let i = 0; i < ltcLines.length; i += 1) {
        if (!dupLine && findDuplicateRegexAlternations(ltcLines[i]).length > 0) dupLine = i + 1;
        if (!diacriticLine && /\.(?:test|exec)\(\s*f\s*\)/.test(ltcLines[i]) && /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/.test(ltcLines[i])) {
          diacriticLine = i + 1;
        }
      }
      if (dupLine) findings.push(`W src/lib/localToolCommands.ts:${dupLine} wykryto powieloną gałąź regex — warto oczyścić.`);
      if (diacriticLine) findings.push(`W src/lib/localToolCommands.ts:${diacriticLine} wykryto martwe polskie ogonki na zmiennej f po foldBasicPl().`);
    } catch { /* ignore */ }
  }

  // 2. Wyszukaj pliki z wysokim wskaźnikiem niepowodzeń z pamięci kognitywnej
  if (memory && typeof memory.getSnapshot === "function") {
    const profiles = Object.values(memory.getSnapshot()?.fileProfiles || {});
    for (const p of profiles) {
      if (Number(p?.failCount || 0) >= 3 && Number(p?.failCount || 0) > Number(p?.passCount || 0)) {
        findings.push(`Plik ${p.path} ma podwyższony wskaźnik błędów (FAIL=${p.failCount} > PASS=${p.passCount}) — zalecana analiza zależności.`);
      }
    }
  }

  // 3. Prawdziwe diffy ostatnich 3 commitów autonomicznych (zredagowane i przycięte)
  let recentDiffsText = "";
  try {
    const rawDiff = execFileSync(
      "git",
      ["log", "-n", "3", "-p", "--stat", "--grep=forge-24x7"],
      {
        cwd: root,
        env: sanitizeChildEnv(process.env),
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        timeout: 8000,
      },
    );
    recentDiffsText = String(redactDeep(rawDiff).value || "").slice(0, 3200);
  } catch {
    recentDiffsText = "";
  }

  return {
    findings,
    recentDiffsText,
    checkedAt: new Date().toISOString(),
  };
}

const SYNC_STATE_REL = path.join(".jarvis-forge", "live-jarvis-sync.json");

/**
 * Ciągły Hot-Sync: po każdym zatwierdzonym commicie w `src/`/`public/`/`index.html`
 * uruchamia w tle pojedynczy `vite build`, żeby działający JARVIS ładował świeże ulepszenia.
 */
export function createLiveJarvisBundleSyncer({ repoRoot, onStatusChange = null } = {}) {
  const root = path.resolve(repoRoot || process.cwd());
  const statePath = path.join(root, SYNC_STATE_REL);

  let state = {
    status: "idle", // idle | building | synced | error
    lastSyncedCommitSha: null,
    lastSyncedTitle: null,
    lastSyncedAt: null,
    syncedCount: 0,
    lastDurationMs: null,
    lastError: null,
    pendingTrigger: null,
  };

  try {
    if (fs.existsSync(statePath)) {
      const saved = JSON.parse(fs.readFileSync(statePath, "utf8"));
      if (saved && typeof saved === "object") {
        state = {
          ...state,
          ...saved,
          status: saved.status === "building" ? "idle" : (saved.status || "idle"),
          pendingTrigger: null,
        };
      }
    }
  } catch { /* start fresh */ }

  let building = false;

  const persist = () => {
    try {
      const { pendingTrigger: _drop, ...safe } = state;
      atomicWriteFile(statePath, JSON.stringify(safe, null, 2) + "\n", { mode: 0o600 });
    } catch { /* ignore */ }
    if (typeof onStatusChange === "function") {
      try { onStatusChange(getSyncStatus()); } catch { /* ignore */ }
    }
  };

  const getSyncStatus = () => ({
    status: state.status,
    lastSyncedCommitSha: state.lastSyncedCommitSha,
    lastSyncedTitle: state.lastSyncedTitle,
    lastSyncedAt: state.lastSyncedAt,
    syncedCount: Number(state.syncedCount || 0),
    lastDurationMs: state.lastDurationMs,
    lastError: state.lastError,
  });

  function affectsJarvisRuntime(changedFiles = []) {
    return (Array.isArray(changedFiles) ? changedFiles : []).some((entry) => {
      const rel = normalizeRel(typeof entry === "string" ? entry : entry?.path || "");
      return rel.startsWith("src/") || rel.startsWith("public/") || rel === "index.html";
    });
  }

  function runSingleBuild({ commitSha, taskTitle }) {
    building = true;
    state.status = "building";
    state.lastError = null;
    persist();

    const startedAt = Date.now();
    const viteBin = resolveFastLocalBin(root, "vite");
    execFile(
      viteBin.cmd,
      [...viteBin.prefixArgs, "build"],
      {
        cwd: root,
        env: sanitizeChildEnv(process.env),
        timeout: 180_000,
        maxBuffer: 2_000_000,
      },
      (err, _stdout, stderr) => {
        const dur = Date.now() - startedAt;
        building = false;
        if (!err) {
          state.status = "synced";
          state.lastSyncedCommitSha = commitSha || state.lastSyncedCommitSha;
          state.lastSyncedTitle = String(taskTitle || "").slice(0, 120) || state.lastSyncedTitle;
          state.lastSyncedAt = new Date().toISOString();
          state.syncedCount = Number(state.syncedCount || 0) + 1;
          state.lastDurationMs = dur;
          state.lastError = null;
        } else {
          state.status = "error";
          state.lastDurationMs = dur;
          state.lastError = String(stderr || err.message || "vite build failed").slice(0, 300);
        }
        persist();

        if (state.pendingTrigger) {
          const next = state.pendingTrigger;
          state.pendingTrigger = null;
          runSingleBuild(next);
        }
      },
    );
  }

  function triggerSync({ commitSha, taskTitle, changedFiles = [] } = {}) {
    if (!affectsJarvisRuntime(changedFiles)) {
      return { triggered: false, reason: "no_runtime_files", status: getSyncStatus() };
    }
    if (process.env.VITEST) {
      return { triggered: false, reason: "vitest_guard", status: getSyncStatus() };
    }
    if (building) {
      state.pendingTrigger = { commitSha, taskTitle };
      return { triggered: true, queued: true, status: getSyncStatus() };
    }
    runSingleBuild({ commitSha, taskTitle });
    return { triggered: true, queued: false, status: getSyncStatus() };
  }

  return {
    getSyncStatus,
    triggerSync,
    affectsJarvisRuntime,
  };
}
