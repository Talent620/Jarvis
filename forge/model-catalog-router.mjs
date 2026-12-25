/**
 * JARVIS FORGE 10.0 — Katalog Modeli „Który do czego” i Inteligentny Router Złożoności.
 *
 * Łączy deterministyczną ocenę trudności z `forge/adaptive.mjs` (`assessTaskDifficulty`)
 * z klasyfikacją intencji zadania oraz rzeczywistą dostępnością silników i polityką prywatności.
 */
import { assessTaskDifficulty } from "./adaptive.mjs";

export const FORGE_MODEL_CATALOG = [
  {
    id: "qwen4_35b_opencode",
    title: "Qwen4 35B A3B (OpenCode CLI · NVIDIA NIM ×2)",
    shortLabel: "Qwen4 35B · OpenCode",
    engine: "opencode",
    agyModel: null,
    providerLabel: "NVIDIA NIM ×2 (rotacja)",
    costBadge: "0.00 PLN FREE",
    zeroCostStrict: true,
    speedTier: "instant",
    speedLabelPl: "⚡ Błyskawiczny",
    complexityFit: "simple_medium",
    supportsWorktreeWrite: true,
    supportsIndependentReview: true,
    bestForPl: "Codzienne pisanie funkcji TypeScript/JS/Python, szybkie poprawki w 1–3 plikach, dopisywanie testów jednostkowych i praca w tle w Git worktree za 0 zł.",
    avoidWhenPl: "Bardzo rozległe przebudowy architektury obejmujące >8 powiązanych modułów lub subtelne wyścigi wielowątkowe.",
    examplesPl: ["Popraw walidację pola i dodaj test", "Dodaj prosty helper ES2019"],
  },
  {
    id: "qwen4_35b_qwen_code",
    title: "Qwen Code CLI (Qwen4 35B · NVIDIA NIM ×2)",
    shortLabel: "Qwen Code · NIM",
    engine: "qwen_code",
    agyModel: null,
    providerLabel: "NVIDIA NIM ×2 (stream-json)",
    costBadge: "0.00 PLN FREE",
    zeroCostStrict: true,
    speedTier: "instant",
    speedLabelPl: "⚡ Błyskawiczny",
    complexityFit: "simple_medium",
    supportsWorktreeWrite: true,
    bestForPl: "Szybki agent terminalowy stream-json do refaktoryzacji pojedynczych modułów, skryptów Node/Bash i szybkich napraw błędów składni/typów za 0 zł.",
    avoidWhenPl: "Zadania wymagające głębokiego audytu bezpieczeństwa całego repozytorium.",
    examplesPl: ["Uporządkuj typy w jednym pliku", "Napraw błąd składni lub importu"],
  },
  {
    id: "forge_free_autopilot",
    title: "Forge Free Mesh Autopilot (Qwen4 35B + Nemotron 3.5 + Cohere Command-A)",
    shortLabel: "Forge Free Autopilot",
    engine: "forge_free_mesh",
    agyModel: null,
    providerLabel: "Zespół 4-rolny (0 PLN)",
    costBadge: "0.00 PLN FREE",
    zeroCostStrict: true,
    speedTier: "balanced",
    speedLabelPl: "⚙ Zespół 4-rolny",
    complexityFit: "medium",
    supportsWorktreeWrite: true,
    supportsIndependentReview: true,
    bestForPl: "Pełny autonomiczny cykl Plan → Kod → Testy → Niezależna Recenzja Cross-Model (Cohere Command-A) z checkpointami i auto-rollbackiem przy koszcie 0.00 PLN.",
    avoidWhenPl: "Błyskawiczne pytania tylko do odczytu (użyj szybszego trybu Read-Only CLI).",
    examplesPl: ["Zbuduj nową funkcję z testami za 0 zł", "Napraw regresję z automatycznym rollbackiem"],
  },
  {
    id: "claude_sonnet_5_5_ultra",
    title: "Claude Sonnet 5.5 (High · Google AI Ultra)",
    shortLabel: "Claude Sonnet 5.5",
    engine: "claude_ultra",
    agyModel: "claude-sonnet-5-5-high",
    providerLabel: "Antigravity CLI (Ultra)",
    costBadge: "GOOGLE AI ULTRA",
    zeroCostStrict: false,
    speedTier: "balanced",
    speedLabelPl: "⚙ Chirurgiczny kod",
    complexityFit: "medium_hard",
    supportsWorktreeWrite: true,
    bestForPl: "Najczystszy kod produkcyjny TypeScript/React/Electron, precyzyjna przebudowa komponentów UI, naprawa złożonych testów Vitest i bezbłędne diffy.",
    avoidWhenPl: "Trywialne literówki (szkoda limitu Ultra — użyj darmowego Qwen4 35B).",
    examplesPl: ["Refaktor modułu TypeScript i testów", "Precyzyjna naprawa błędu w React/Electron"],
  },
  {
    id: "claude_opus_5_5_ultra",
    title: "Claude Opus 5.5 (High · Google AI Ultra)",
    shortLabel: "Claude Opus 5.5",
    engine: "claude_ultra",
    agyModel: "claude-opus-5-5-high",
    providerLabel: "Antigravity CLI (Ultra)",
    costBadge: "GOOGLE AI ULTRA",
    zeroCostStrict: false,
    speedTier: "deep",
    speedLabelPl: "🧠 Flagowy Architekt",
    complexityFit: "hard",
    supportsWorktreeWrite: true,
    supportsIndependentReview: true,
    bestForPl: "Najtrudniejsza architektura wieloplikowa, głębokie i nieoczywiste błędy systemowe, audyty bezpieczeństwa IPC/OAuth, trudne wyścigi asynchroniczne.",
    avoidWhenPl: "Drobne zmiany kosmetyczne lub proste skrypty pomocnicze (wolniejszy głębszy namysł).",
    examplesPl: ["Audyt bezpieczeństwa mostu IPC/OAuth", "Złożona architektura wielomodułowa"],
  },
  {
    id: "gemini_4_neon_ultra",
    title: "Gemini 4 Neon (High · Antigravity Ultra)",
    shortLabel: "Gemini 4 Neon",
    engine: "antigravity",
    agyModel: "gemini-4-neon-high",
    providerLabel: "Antigravity CLI (Ultra)",
    costBadge: "GOOGLE AI ULTRA",
    zeroCostStrict: false,
    speedTier: "instant",
    speedLabelPl: "⚡ Szybki Agent Ultra",
    complexityFit: "medium",
    supportsWorktreeWrite: true,
    bestForPl: "Błyskawiczna orientacja w wielkim repozytorium, projektowanie nowoczesnych interfejsów UI/CSS, integracje API i szybka praca wielokrokowa.",
    avoidWhenPl: "Gdy wymagany jest tryb 100% offline na prywatnym kodzie klienta.",
    examplesPl: ["Nowy panel UI/CSS bez blur", "Integracja nowego endpointu API"],
  },
  {
    id: "gemini_4_hydrogen_ultra",
    title: "Gemini 4 Hydrogen (High · Antigravity Ultra)",
    shortLabel: "Gemini 4 Hydrogen",
    engine: "antigravity",
    agyModel: "gemini-4-hydrogen-high",
    providerLabel: "Antigravity CLI (Ultra)",
    costBadge: "GOOGLE AI ULTRA",
    zeroCostStrict: false,
    speedTier: "deep",
    speedLabelPl: "🧠 Głęboka Logika",
    complexityFit: "hard",
    supportsWorktreeWrite: true,
    bestForPl: "Złożone algorytmy, matematyka, parsery, optymalizacja wydajności CPU/RAM, maszyny stanów i logika routingu.",
    avoidWhenPl: "Proste poprawki tekstowe i formatowanie.",
    examplesPl: ["Optymalizacja wydajności pętli/RAM", "Budowa złożonego parsera lub routera"],
  },
  {
    id: "gemini_orchestrator_ultra",
    title: "Gemini Pro Orchestrator (Neon · Antigravity Ultra)",
    shortLabel: "Gemini Orchestrator",
    engine: "antigravity",
    agyModel: "gemini-pro-orchestrator-neon",
    providerLabel: "Antigravity CLI (Ultra)",
    costBadge: "GOOGLE AI ULTRA",
    zeroCostStrict: false,
    speedTier: "deep",
    speedLabelPl: "🧠 Orkiestrator Repo",
    complexityFit: "hard",
    supportsWorktreeWrite: true,
    bestForPl: "Planowanie i koordynacja dużych wdrożeń dotykających jednocześnie backendu, frontendu, mostu Electron i zestawu testów.",
    avoidWhenPl: "Szybkie poprawki w jednym pliku.",
    examplesPl: ["Wdrożenie pełnego modułu End-to-End", "Migracja architektury w całym repo"],
  },
  {
    id: "codex_exec_review",
    title: "OpenAI Codex CLI (exec & review · ChatGPT Sub)",
    shortLabel: "Codex CLI",
    engine: "codex",
    agyModel: null,
    providerLabel: "OpenAI Codex (ChatGPT Sub)",
    costBadge: "CHATGPT SUB",
    zeroCostStrict: false,
    speedTier: "balanced",
    speedLabelPl: "🔍 Sandbox & Code Review",
    complexityFit: "review_medium",
    supportsWorktreeWrite: true,
    supportsIndependentReview: true,
    bestForPl: "Rygorystyczny Code Review zmian Git (codex review), wykrywanie ukrytych regresji w diffach oraz autonomiczne zadania w izolowanym sandboxie.",
    avoidWhenPl: "Zadania wymagające specyficznego modelu Claude lub pracy offline.",
    examplesPl: ["Code review ostatnich zmian Git", "Sprawdź regresje w diffie"],
  },
  {
    id: "gemini_cli_free_eea",
    title: "Gemini CLI (Google OAuth / AI Studio Free EOG)",
    shortLabel: "Gemini CLI Free",
    engine: "gemini_cli",
    agyModel: null,
    providerLabel: "Google AI Studio (EOG Free)",
    costBadge: "0.00 PLN / OAUTH",
    zeroCostStrict: true,
    speedTier: "balanced",
    speedLabelPl: "⚙ Duży kontekst 120k",
    complexityFit: "medium",
    supportsWorktreeWrite: true,
    bestForPl: "Analiza dużych plików, dokumentacji technicznej, logów błędów i przegląd wielu modułów naraz w strumieniu stream-json.",
    avoidWhenPl: "Ścisła polityka Private Client Repo bez zgody na chmurę.",
    examplesPl: ["Przeanalizuj duży log i specyfikację", "Podsumuj zależności 20 plików"],
  },
  {
    id: "nemotron_550b_ultra_free",
    title: "NVIDIA Nemotron-3 Ultra 550B (NIM ×2 · 0,00 PLN)",
    shortLabel: "Nemotron 550B · NIM",
    engine: "forge_free_mesh",
    agyModel: null,
    providerLabel: "NVIDIA NIM ×2 (flagship 550B)",
    costBadge: "0.00 PLN FREE",
    zeroCostStrict: true,
    speedTier: "deep",
    speedLabelPl: "🧠 Flagowy 550B (1,2 s)",
    complexityFit: "hard",
    supportsWorktreeWrite: true,
    bestForPl: "Zweryfikowany na żywo darmowy gigant 550B z pełnym tool-callingiem — architektura, wieloplikowe refaktory i najtrudniejsze bugi za 0 zł.",
    avoidWhenPl: "Proste literówki i komentarze (szybszy jest Qwen4 35B).",
    examplesPl: ["Zaprojektuj architekturę modułu za 0 zł", "Znajdź przyczynę trudnej regresji"],
  },
  {
    id: "cohere_command_a_free",
    title: "Cohere Command-A 111B (Agentic Coder · 0,00 PLN)",
    shortLabel: "Command-A 111B",
    engine: "forge_free_mesh",
    agyModel: null,
    providerLabel: "Cohere Trial/Free API",
    costBadge: "0.00 PLN FREE",
    zeroCostStrict: true,
    speedTier: "balanced",
    speedLabelPl: "🔍 Niezależny Reviewer",
    complexityFit: "medium_hard",
    supportsWorktreeWrite: true,
    bestForPl: "Świetne wywołania narzędzi, niezależna recenzja cross-model po Qwen4/Nemotron i praca w długim kontekście bez kosztów.",
    avoidWhenPl: "Bardzo częste zapytania sekundowe (chroni limit RPM).",
    examplesPl: ["Przeprowadź recenzję zmian Qwen4", "Napisz precyzyjny test integracyjny"],
  },
  {
    id: "ollama_custom_local",
    title: "Własny Model Ollama (Lokalny lub LAN GPU · Offline)",
    shortLabel: "Własny Ollama",
    engine: "forge_free_mesh",
    agyModel: null,
    providerLabel: "Ollama Local / LAN (0 PLN)",
    costBadge: "OFFLINE 0 PLN",
    zeroCostStrict: true,
    speedTier: "balanced",
    speedLabelPl: "🦙 Prywatny 100% lokalnie",
    complexityFit: "medium",
    supportsWorktreeWrite: true,
    bestForPl: "Kod klientów objęty tajemnicą (Private Client Repo), praca offline i własne modele np. qwen2.5-coder:14b, qwen3:8b, deepseek-r1:8b, codestral:22b.",
    avoidWhenPl: "Słabe CPU bez GPU przy bardzo dużych repozytoriach (na CPU użyj mniejszych modeli 3B–7B).",
    examplesPl: ["Pracuj 100% offline na prywatnym repo", "Użyj mojego modelu na serwerze LAN"],
  },
  {
    id: "arena_3_models",
    title: "Arena Porównawcza (Do 3 Silników Równolegle)",
    shortLabel: "Arena 3 Silników",
    engine: "arena",
    agyModel: null,
    providerLabel: "Multi-Model Read-Only",
    costBadge: "MULTI-MODEL",
    zeroCostStrict: false,
    speedTier: "deep",
    speedLabelPl: "⚔ 3 opinie równolegle",
    complexityFit: "compare",
    supportsWorktreeWrite: false,
    bestForPl: "Porównanie 3 niezależnych diagnoz trudnego błędu lub 3 propozycji architektury w bezpiecznym trybie Read-Only przed podjęciem decyzji.",
    avoidWhenPl: "Bezpośredni zapis zmian na dysk (Arena działa w trybie tylko do odczytu).",
    examplesPl: ["Porównaj 3 podejścia do cache", "Zderz diagnozy 3 modeli na bugu"],
  },
];

const MODEL_BY_ID = new Map(FORGE_MODEL_CATALOG.map((m) => [m.id, m]));

const DIFFICULTY_LABEL_PL = {
  simple: "Proste",
  medium: "Średnie",
  hard: "Złożone",
};

function foldPl(raw) {
  return String(raw || "")
    .toLowerCase()
    .replace(/ą/g, "a")
    .replace(/ć/g, "c")
    .replace(/ę/g, "e")
    .replace(/ł/g, "l")
    .replace(/ń/g, "n")
    .replace(/ó/g, "o")
    .replace(/ś/g, "s")
    .replace(/[źż]/g, "z");
}

/**
 * Deterministyczny klasyfikator intencji zadania programistycznego.
 */
export function classifyCodingIntent(goal, preferIndependentReview = false) {
  const preferredReviewerModelId = preferIndependentReview
    ? (FORGE_MODEL_CATALOG.find((model) => model.supportsIndependentReview)?.id || null)
    : null;
  const withReviewer = (res) => (preferredReviewerModelId ? { ...res, preferredReviewerModelId } : res);

  const f = foldPl(goal);
  if (!f.trim()) {
    return withReviewer({ id: "feature_build", labelPl: "Budowa funkcji i testów" });
  }
  if (/(porownaj|arena|trzy modele|3 modele|kilka podejsc|zderz diagnoz)/.test(f)) {
    return withReviewer({ id: "compare_arena", labelPl: "Porównanie wielu modeli (Arena)" });
  }
  if (/(code review|przejrzyj diff|przejrzyj zmiany|ocen kod|recenzj|sprawdz commit|\breview\b)/.test(f)) {
    return withReviewer({ id: "code_review", labelPl: "Code Review i audyt zmian" });
  }
  if (/(bezpieczenstw|sekret|wyciek|\bxss\b|injection|\boauth\b|\bipc\b|uprawnieni|audyt)/.test(f)) {
    return withReviewer({ id: "security_audit", labelPl: "Audyt bezpieczeństwa i uprawnień" });
  }
  if (/(literowk|komentarz|zmien nazw|drobna poprawk|ustaw wartosc|szybka poprawk)/.test(f)) {
    return withReviewer({ id: "quick_edit", labelPl: "Szybka poprawka / 1 plik" });
  }
  if (/(napraw|\bblad\b|\bbug\b|crash|stack trace|nie dziala|regresj|wyscig|race condition|failing|wyjatek)/.test(f)) {
    return withReviewer({ id: "bug_hunt", labelPl: "Diagnoza i naprawa błędu" });
  }
  if (/(architektur|orkiestracj|wieloplikow|podsystem|algorytm|wydajnosc|optymalizacj|migracj|parser)/.test(f)) {
    return withReviewer({ id: "architecture", labelPl: "Architektura i głęboka przebudowa" });
  }
  if (/(interfejs|wyglad|komponent|widok|panel|\bcss\b|\bstyl\b|zakladk|uklad|matrix|\bui\b|\bux\b)/.test(f)) {
    return withReviewer({ id: "ui_ux", labelPl: "Interfejs UI/UX i komponenty" });
  }
  if (f.trim().length < 48 && !/(test|modul|api|baza|serwer|electron)/.test(f)) {
    return withReviewer({ id: "quick_edit", labelPl: "Szybka poprawka / 1 plik" });
  }
  return withReviewer({ id: "feature_build", labelPl: "Budowa funkcji i testów" });
}

function buildReadySet(harnessesStatus = []) {
  if (!Array.isArray(harnessesStatus) || harnessesStatus.length === 0) return null;
  const set = new Set();
  for (const h of harnessesStatus) {
    if (h && h.id && h.status === "ready") set.add(String(h.id));
  }
  // `forge_free_mesh` i `arena` są zawsze logicznie obsługiwane przez serwer
  set.add("forge_free_mesh");
  set.add("arena");
  return set;
}

function isEngineAvailable(engine, readySet) {
  if (!readySet) return true;
  if (engine === "forge_free_mesh" || engine === "arena") return true;
  return readySet.has(engine);
}

function pickAvailableModel(preferredIds, readySet) {
  for (const id of preferredIds) {
    const item = MODEL_BY_ID.get(id);
    if (item && isEngineAvailable(item.engine, readySet)) return item;
  }
  return MODEL_BY_ID.get("forge_free_autopilot");
}

function toRecommendation(item, { mode, reasonPl, costPolicy }) {
  return {
    id: item.id,
    title: item.title,
    shortLabel: item.shortLabel,
    engine: item.engine,
    agyModel: item.agyModel || null,
    mode,
    costPolicy: costPolicy || (item.zeroCostStrict ? "zero_cost" : "subscription_only"),
    costBadge: item.costBadge,
    speedTier: item.speedTier,
    speedLabelPl: item.speedLabelPl,
    zeroCostStrict: Boolean(item.zeroCostStrict),
    bestForPl: item.bestForPl,
    reasonPl,
  };
}

function pickDaemonEngine(recommended, readySet, preferZeroCost) {
  if (recommended.supportsWorktreeWrite && recommended.engine !== "forge_free_mesh" && recommended.engine !== "arena") {
    if (isEngineAvailable(recommended.engine, readySet)) return recommended.engine;
  }
  const order = preferZeroCost
    ? ["opencode", "qwen_code", "gemini_cli", "antigravity", "claude_ultra", "codex"]
    : ["claude_ultra", "antigravity", "codex", "opencode", "qwen_code", "gemini_cli"];
  for (const eng of order) {
    if (isEngineAvailable(eng, readySet)) return eng;
  }
  return "opencode";
}

function buildFallbackChain(primaryEngine, readySet, preferZeroCost) {
  const order = preferZeroCost
    ? ["opencode", "qwen_code", "gemini_cli"]
    : ["opencode", "qwen_code", "claude_ultra", "antigravity", "codex", "gemini_cli"];
  return order.filter((eng) => eng !== primaryEngine && isEngineAvailable(eng, readySet));
}

/**
 * Główny Router Złożoności Modeli JARVIS Forge 10.0.
 */
export function routeForgeModelByComplexity({
  goal = "",
  preferZeroCost = false,
  repoPrivacyPolicy = "eea_safe_free",
  harnessesStatus = [],
  providersStatus = [],
  repoIndex = null,
  memory = null,
} = {}) {
  const cleanGoal = String(goal || "").trim();
  const foldedGoal = foldPl(cleanGoal);
  const rawDiff = assessTaskDifficulty({ goal: cleanGoal || "Nowa funkcja", repoIndex, memory });
  const intent = classifyCodingIntent(cleanGoal);
  const readySet = buildReadySet(harnessesStatus);

  // Delikatna korekta oceny dla jasno określonych typów złożoności
  let score = Number(rawDiff?.score || 0);
  let level = rawDiff?.level || "medium";
  if (intent.id === "quick_edit" && score > 32) {
    score = 22;
    level = "simple";
  } else if ((intent.id === "architecture" || intent.id === "security_audit") && score < 62) {
    score = Math.max(score, 68);
    level = "hard";
  } else if (intent.id === "compare_arena" && score < 50) {
    score = Math.max(score, 58);
    level = "medium";
  }

  const difficulty = {
    level,
    labelPl: DIFFICULTY_LABEL_PL[level] || "Średnie",
    score: Math.max(0, Math.min(100, Math.round(score))),
    reasons: Array.isArray(rawDiff?.reasons) ? rawDiff.reasons : [],
  };

  const hasLocalOllama = Array.isArray(providersStatus)
    && providersStatus.some((p) => p && p.id === "ollama" && p.status === "ready");

  let selectedItem;
  let mode = "write";
  let costPolicy = "zero_cost";
  let reasonPl = "";
  let altIds = [];

  if (repoPrivacyPolicy === "private_client_repo") {
    selectedItem = MODEL_BY_ID.get("forge_free_autopilot");
    mode = "write";
    costPolicy = "local_only";
    reasonPl = hasLocalOllama
      ? "Polityka Private Client Repo blokuje chmurę — zadanie idzie lokalnie przez Ollamę w Forge Free Mesh (0% danych poza komputerem)."
      : "Polityka Private Client Repo blokuje zewnętrzne API — uruchom lokalną Ollamę, aby wykonać zadanie bez wysyłania kodu poza komputer.";
    altIds = ["forge_free_autopilot"];
  } else if (intent.id === "compare_arena") {
    selectedItem = MODEL_BY_ID.get("arena_3_models");
    mode = "read_only";
    reasonPl = "Wykryto prośbę o porównanie podejść — Arena uruchomi do 3 niezależnych silników równolegle w bezpiecznym trybie tylko do odczytu.";
    altIds = ["claude_opus_5_5_ultra", "qwen4_35b_opencode"];
  } else if (intent.id === "code_review") {
    if (preferZeroCost) {
      selectedItem = pickAvailableModel(["qwen4_35b_opencode", "qwen4_35b_qwen_code", "forge_free_autopilot"], readySet);
      mode = "read_only";
      reasonPl = "Tryb ściśle 0.00 PLN: darmowy Qwen4 35B wykona szybkie Code Review w trybie Read-Only bez naruszania kodu.";
      altIds = ["forge_free_autopilot", "codex_exec_review"];
    } else {
      selectedItem = pickAvailableModel(["codex_exec_review", "claude_sonnet_5_5_ultra", "qwen4_35b_opencode"], readySet);
      mode = selectedItem.engine === "codex" ? "review" : "read_only";
      reasonPl = selectedItem.engine === "codex"
        ? "Codex CLI posiada dedykowany tryb codex review zoptymalizowany do wychwytywania regresji i luk w diffie Git."
        : "Wybrano najlepszy dostępny recenzent kodu w trybie bezpiecznego odczytu.";
      altIds = ["claude_sonnet_5_5_ultra", "qwen4_35b_opencode"];
    }
  } else if (preferZeroCost) {
    if (difficulty.level === "simple" || intent.id === "quick_edit") {
      selectedItem = pickAvailableModel(["qwen4_35b_opencode", "qwen4_35b_qwen_code", "forge_free_autopilot"], readySet);
      mode = "write";
      reasonPl = "Proste zadanie w trybie 0.00 PLN: Qwen4 35B (NVIDIA NIM ×2) wykona chirurgiczną zmianę błyskawicznie i bez kosztów.";
      altIds = ["qwen4_35b_qwen_code", "forge_free_autopilot"];
    } else {
      selectedItem = MODEL_BY_ID.get("forge_free_autopilot");
      mode = "write";
      reasonPl = "Tryb ściśle 0.00 PLN dla zadania średniego/złożonego: Forge Free Mesh uruchomi 4-rolny zespół (Qwen4 35B + testy + recenzent Cohere Command-A).";
      altIds = ["qwen4_35b_opencode", "qwen4_35b_qwen_code"];
    }
  } else if (difficulty.level === "simple" && intent.id === "quick_edit") {
    selectedItem = pickAvailableModel(["qwen4_35b_opencode", "qwen4_35b_qwen_code", "forge_free_autopilot"], readySet);
    mode = "write";
    reasonPl = "Drobna zmiana o niskiej złożoności — darmowy Qwen4 35B zrobi ją natychmiast i oszczędzi limit Google AI Ultra na cięższe zadania.";
    altIds = ["claude_sonnet_5_5_ultra", "qwen4_35b_qwen_code"];
  } else if (intent.id === "security_audit") {
    selectedItem = pickAvailableModel(["claude_opus_5_5_ultra", "codex_exec_review", "forge_free_autopilot"], readySet);
    mode = /(napraw|wdroz|zabezpiecz|usun wyciek|dodaj ochrone)/.test(foldedGoal) ? "write" : "read_only";
    reasonPl = "Audyt bezpieczeństwa wymaga najgłębszej analizy zagrożeń IPC/OAuth/sekretów — Claude Opus 5.5 wyłapie subtelne luki architektoniczne.";
    altIds = ["codex_exec_review", "forge_free_autopilot"];
  } else if (intent.id === "ui_ux") {
    if (difficulty.level === "hard") {
      selectedItem = pickAvailableModel(["claude_sonnet_5_5_ultra", "gemini_4_neon_ultra", "qwen4_35b_opencode"], readySet);
      reasonPl = "Złożona przebudowa interfejsu React/TypeScript — Claude Sonnet 5.5 zapewni czysty kod i ochronę kontraktów UI/CSS.";
    } else {
      selectedItem = pickAvailableModel(["gemini_4_neon_ultra", "claude_sonnet_5_5_ultra", "qwen4_35b_opencode"], readySet);
      reasonPl = "Zadanie UI/UX — Gemini 4 Neon błyskawicznie nawiguje po komponentach i stylach z zachowaniem zasad Zero-Blur.";
    }
    mode = "write";
    altIds = ["claude_sonnet_5_5_ultra", "qwen4_35b_opencode"];
  } else if (difficulty.level === "hard" || intent.id === "architecture") {
    if (/(algorytm|matemat|parser|wydajnosc|optymalizacj|router|maszyna stanow)/.test(foldedGoal)) {
      selectedItem = pickAvailableModel(["gemini_4_hydrogen_ultra", "claude_opus_5_5_ultra", "forge_free_autopilot"], readySet);
      reasonPl = "Zadanie algorytmiczne/wydajnościowe o wysokiej złożoności — Gemini 4 Hydrogen specjalizuje się w głębokiej logice i optymalizacji.";
      altIds = ["claude_opus_5_5_ultra", "qwen4_35b_opencode"];
    } else if (/(orkiestracj|end-to-end|caly modul|calego repo|migracj)/.test(foldedGoal)) {
      selectedItem = pickAvailableModel(["gemini_orchestrator_ultra", "claude_opus_5_5_ultra", "forge_free_autopilot"], readySet);
      reasonPl = "Szeroka zmiana wielowarstwowa — Gemini Pro Orchestrator najlepiej koordynuje backend, frontend, IPC i testy.";
      altIds = ["claude_opus_5_5_ultra", "forge_free_autopilot"];
    } else {
      selectedItem = pickAvailableModel(["claude_opus_5_5_ultra", "gemini_4_hydrogen_ultra", "codex_exec_review", "forge_free_autopilot"], readySet);
      reasonPl = "Wysoka złożoność architektoniczna lub trudny błąd — Claude Opus 5.5 najlepiej identyfikuje przyczyny źródłowe i chroni kontrakty.";
      altIds = ["gemini_orchestrator_ultra", "forge_free_autopilot"];
    }
    mode = "write";
  } else {
    // Standardowe zadanie średniej trudności (feature_build / bug_hunt)
    selectedItem = pickAvailableModel(["claude_sonnet_5_5_ultra", "gemini_4_neon_ultra", "qwen4_35b_opencode", "forge_free_autopilot"], readySet);
    mode = "write";
    reasonPl = selectedItem.id === "claude_sonnet_5_5_ultra"
      ? "Standardowa funkcja lub naprawa błędu — Claude Sonnet 5.5 daje najlepszy balans szybkości i chirurgicznej jakości kodu TypeScript/React."
      : "Dobrano najlepszy aktualnie gotowy silnik dla zadania o średniej złożoności.";
    altIds = ["qwen4_35b_opencode", "forge_free_autopilot"];
  }

  const recommended = toRecommendation(selectedItem, { mode, reasonPl, costPolicy });
  const daemonRecommendedEngine = pickDaemonEngine(selectedItem, readySet, preferZeroCost);
  const fallbackChain = buildFallbackChain(daemonRecommendedEngine, readySet, preferZeroCost);

  // Zadbaj, aby alternatywy szanowały prywatność oraz preferZeroCost (ZERO wycieku paid/sub do FREE LOCK!)
  const altSeen = new Set([recommended.id]);
  const alternatives = [];
  const candidateAltPool = repoPrivacyPolicy === "private_client_repo"
    ? ["ollama_custom_local", "forge_free_autopilot"]
    : (preferZeroCost
      ? [...altIds, "qwen4_35b_opencode", "qwen4_35b_qwen_code", "forge_free_autopilot", "nemotron_550b_ultra_free"]
      : [...altIds, "qwen4_35b_opencode", "forge_free_autopilot", "claude_sonnet_5_5_ultra"]);
  for (const id of candidateAltPool) {
    if (altSeen.has(id)) continue;
    const item = MODEL_BY_ID.get(id);
    if (!item) continue;
    if (preferZeroCost && !item.zeroCostStrict) continue;
    altSeen.add(id);
    alternatives.push(toRecommendation(item, {
      mode: item.engine === "codex" ? "review" : (item.engine === "arena" ? "read_only" : "write"),
      reasonPl: item.zeroCostStrict ? "Alternatywa bez kosztów (0.00 PLN)." : "Silniejsza alternatywa z pakietu Ultra/Sub.",
    }));
    if (alternatives.length >= 2) break;
  }

  if (alternatives.length > 0 && !recommended.zeroCostStrict && !alternatives.some((a) => a.zeroCostStrict)) {
    const freeItem = MODEL_BY_ID.get("qwen4_35b_opencode");
    if (freeItem) {
      alternatives[alternatives.length - 1] = toRecommendation(freeItem, {
        mode: "write",
        reasonPl: "Darmowa alternatywa (0.00 PLN FREE) oszczędzająca limit Ultra.",
      });
    }
  }

  return {
    ok: true,
    goal: cleanGoal,
    difficulty,
    intent,
    recommended,
    daemonRecommendedEngine,
    alternatives,
    fallbackChain,
    repoPrivacyPolicy,
    preferZeroCost: Boolean(preferZeroCost),
  };
}
