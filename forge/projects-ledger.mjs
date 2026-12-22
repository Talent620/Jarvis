/**
 * JARVIS FORGE 15.0 — Trwały Rejestr Projektów, Samoodhaczająca Checklista
 * oraz Dziennik Potwierdzeń Agenta Kontrolującego (Nadzorcy / Critic, 0,00 PLN).
 *
 * Zapewnia:
 * 1. Osobne, czytelne karty projektów (wbudowane 5 projektów JARVIS 7.0 + własne projekty/życzenia).
 * 2. Autonomiczne odhaczanie punktów checklisty (pełne `VERIFIED_DONE` 100% i częściowe `IN_PROGRESS_PARTIAL` X%)
 *    na podstawie żywych sond kodu (pliki + wymagane symbole), kategorii kolejki 24/7 oraz `linkedTaskIds`.
 * 3. Live-opisy dla każdego projektu: `whatIsDonePl` (Co jest zrobione), `doesItWorkPl` (Czy działa),
 *    `whatIsLeftPl` (Co do zrobienia).
 * 4. Trwały notatnik potwierdzeń Agenta Kontrolującego (`confirmedNotes`) deduplikowany po `milestoneKey`
 *    (wcześniej potwierdzone fakty nigdy nie giną między restartami!).
 * 5. Bezpieczny eksport raportu Markdown `.jarvis-forge/FORGE_PROJECTS_STATUS.md` (`0600`, `redactDeep`).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { atomicWriteFile, redactDeep, sanitizeChildEnv, shortHash } from "./security.mjs";
import { resolveFastLocalBin } from "./self-heal-watchdog.mjs";

const SCHEMA_VERSION = "1.1.0";
const STATE_REL_PATH = path.join(".jarvis-forge", "projects-ledger.json");
const DIGEST_REL_PATH = path.join(".jarvis-forge", "FORGE_PROJECTS_STATUS.md");
const MAX_NOTES_PER_PROJECT = 40;

const PROJECTS_LEDGER_INSTANCES = new Map();

const PL_DIACRITIC_MAP = {
  ą: "a", ć: "c", ę: "e", ł: "l", ń: "n", ó: "o", ś: "s", ź: "z", ż: "z",
  Ą: "a", Ć: "c", Ę: "e", Ł: "l", Ń: "n", Ó: "o", Ś: "s", Ź: "z", Ż: "z",
};

const STOP_WORDS_PL = new Set([
  "oraz", "ktory", "ktora", "ktore", "dla", "bez", "przez", "przy", "jako", "jest",
  "bedzie", "nowy", "nowa", "nowe", "dodaj", "utworz", "zrob", "buduj", "zbuduj",
  "modul", "funkcja", "komponent", "plik", "test", "testy", "testow", "jarvis", "forge",
  "system", "systemu", "praca", "pracy", "dane", "stan", "stanu", "wiecej", "lepsze",
  "popraw", "napraw", "naprawa", "regres", "regresji", "fix", "bug", "error", "blad",
]);

function foldPlText(value) {
  return String(value || "")
    .replace(/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g, (ch) => PL_DIACRITIC_MAP[ch] || ch)
    .toLowerCase();
}

function normalizeStringList(raw, maxItems = 12, maxLen = 140) {
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === "string"
      ? raw.split(/[\r\n,;]+/)
      : [];
  const out = [];
  const seen = new Set();
  for (const entry of arr) {
    const clean = String(entry || "").replace(/\\/g, "/").trim().slice(0, maxLen);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

function collectItemSymbols(item) {
  const syms = [];
  const patterns = Array.isArray(item?.probe?.requiredPatterns) ? item.probe.requiredPatterns : [];
  for (const req of patterns) {
    const pat = String(req?.pattern || "").trim();
    if (pat && syms.indexOf(pat) === -1) syms.push(pat);
  }
  return syms.slice(0, 12);
}

function computeItemStatusMeta(item, project) {
  const status = item?.status || "PENDING";
  const pct = Number(item?.progressPct || 0);
  const hasCommit = /commit:\s*[0-9a-f]{7}|commity:\s*[0-9a-f]{7}/i.test(String(item?.evidencePl || ""));
  if (status === "VERIFIED_DONE") {
    if (hasCommit || project?.lastTestProbeOk === true) {
      return {
        statusBadgeTier: "VERIFIED_TEST_GREEN",
        statusBadgeLabelPl: "🟢 GOTOWE · ZWERYFIKOWANE",
        alreadyBuiltGuard: true,
      };
    }
    return {
      statusBadgeTier: "BUILT_IN_CODE_GREEN",
      statusBadgeLabelPl: "🟩 W KODZIE · NIE BUDUJ 2×",
      alreadyBuiltGuard: true,
    };
  }
  if (status === "IN_PROGRESS_PARTIAL") {
    if (pct >= 50) {
      return {
        statusBadgeTier: "GROWING_GREEN",
        statusBadgeLabelPl: "🌿 RDZEŃ DZIAŁA",
        alreadyBuiltGuard: true,
      };
    }
    return {
      statusBadgeTier: "WORKING_CYAN",
      statusBadgeLabelPl: "🔵 W TOKU",
      alreadyBuiltGuard: false,
    };
  }
  if (status === "NEEDS_FIX") {
    return {
      statusBadgeTier: "NEEDS_FIX_RED",
      statusBadgeLabelPl: "🔴 DO NAPRAWY",
      alreadyBuiltGuard: false,
    };
  }
  return {
    statusBadgeTier: "PENDING_SLATE",
    statusBadgeLabelPl: "⬜ OCZEKUJE",
    alreadyBuiltGuard: false,
  };
}

function computeProjectStatusMeta(project) {
  const ws = project?.workingStatus || "IN_BUILD";
  const pct = Number(project?.overallProgressPct || 0);
  if (ws === "ISSUE_DETECTED") {
    return {
      statusBadgeTier: "ISSUE_RED",
      statusBadgeLabelPl: "🔴 WYMAGA POPRAWKI",
      alreadyBuiltGuard: false,
    };
  }
  if (ws === "WORKS_VERIFIED") {
    if (project?.lastTestProbeOk === true) {
      return {
        statusBadgeTier: "VERIFIED_TEST_GREEN",
        statusBadgeLabelPl: "🟢 POTWIERDZONE TESTEM",
        alreadyBuiltGuard: true,
      };
    }
    return {
      statusBadgeTier: "LIVE_BUILT_GREEN",
      statusBadgeLabelPl: "🟩 ZBUDOWANE · AKTYWNE",
      alreadyBuiltGuard: true,
    };
  }
  if (ws === "PARTIAL_WORKS") {
    if (pct >= 50) {
      return {
        statusBadgeTier: "GROWING_GREEN",
        statusBadgeLabelPl: "🌿 RDZEŃ DZIAŁA · ROZWIJANE",
        alreadyBuiltGuard: true,
      };
    }
    return {
      statusBadgeTier: "IN_PROGRESS_CYAN",
      statusBadgeLabelPl: "🔵 W BUDOWIE",
      alreadyBuiltGuard: false,
    };
  }
  return {
    statusBadgeTier: "PENDING_AMBER",
    statusBadgeLabelPl: "🟡 OCZEKUJE W KOLEJCE",
    alreadyBuiltGuard: false,
  };
}

function buildDefaultNotebookForItem(item, project, existing = null) {
  const nowIso = new Date().toISOString();
  const baseFiles = normalizeStringList([
    ...(Array.isArray(item?.targetFiles) ? item.targetFiles : []),
    ...(Array.isArray(item?.probe?.files) ? item.probe.files : []),
    ...(item?.verifyTestFile ? [item.verifyTestFile] : []),
  ], 10);
  const baseSymbols = collectItemSymbols(item);
  const commitMatch = String(item?.evidencePl || "").match(/(?:commit|commity):\s*([0-9a-f]{7,10})/i);
  const defaultWhat = String(item?.prompt || item?.titlePl || "").trim().slice(0, 360);
  const defaultHow = [
    item?.evidencePl ? `Stan: ${item.evidencePl}.` : "",
    item?.verifyTestFile ? `Weryfikacja testem: npx vitest run --maxWorkers=1 ${item.verifyTestFile}.` : "",
    item?.categoryId ? `Powiązana kategoria kolejki 24/7: ${item.categoryId}.` : "",
  ].filter(Boolean).join(" ").slice(0, 420) || "Rozwijaj punkt zgodnie z kontraktem projektu (ES2019, Zero-Blur, brak wycieków sekretów).";

  const isDone = item?.status === "VERIFIED_DONE";
  const defaultGuard = isDone || item?.progressPct >= 50
    ? `Już ${isDone ? "zbudowane 100%" : `wdrożone w ${item.progressPct}%`} w ${baseFiles.slice(0, 3).join(", ") || "repozytorium"}${baseSymbols.length ? ` (symbole: ${baseSymbols.slice(0, 4).join(", ")})` : ""} — NIE buduj drugi raz od zera, tylko rozszerzaj istniejący kod.`
    : "";

  const prev = existing && typeof existing === "object" ? existing : {};
  const userEdited = prev.updatedBy === "user";
  return {
    whatPl: (userEdited && prev.whatPl) ? prev.whatPl : (prev.whatPl || defaultWhat),
    whereFiles: (userEdited && Array.isArray(prev.whereFiles) && prev.whereFiles.length > 0)
      ? normalizeStringList(prev.whereFiles, 12)
      : normalizeStringList([...(Array.isArray(prev.whereFiles) ? prev.whereFiles : []), ...baseFiles], 12),
    whereSymbols: (userEdited && Array.isArray(prev.whereSymbols) && prev.whereSymbols.length > 0)
      ? normalizeStringList(prev.whereSymbols, 12)
      : normalizeStringList([...(Array.isArray(prev.whereSymbols) ? prev.whereSymbols : []), ...baseSymbols], 12),
    howItWorksPl: (userEdited && prev.howItWorksPl) ? prev.howItWorksPl : (defaultHow || prev.howItWorksPl || ""),
    doNotRebuildPl: (userEdited && prev.doNotRebuildPl) ? prev.doNotRebuildPl : (defaultGuard || prev.doNotRebuildPl || ""),
    userNotesPl: String(prev.userNotesPl || "").slice(0, 1200),
    supervisorNotesPl: String(prev.supervisorNotesPl || "").slice(0, 800),
    lastCommitSha: (commitMatch && commitMatch[1]) || prev.lastCommitSha || null,
    updatedAt: prev.updatedAt || nowIso,
    updatedBy: prev.updatedBy || "system",
  };
}

function buildDefaultNotebookForProject(project, existing = null) {
  const nowIso = new Date().toISOString();
  const items = Array.isArray(project?.checklist) ? project.checklist : [];
  const allFiles = [];
  const allSymbols = [];
  const builtTitles = [];
  for (const it of items) {
    if (Array.isArray(it?.targetFiles)) allFiles.push(...it.targetFiles);
    if (Array.isArray(it?.probe?.files)) allFiles.push(...it.probe.files);
    if (it?.verifyTestFile) allFiles.push(it.verifyTestFile);
    allSymbols.push(...collectItemSymbols(it));
    if (it?.status === "VERIFIED_DONE") builtTitles.push(it.titlePl);
  }
  if (project?.verifyTestFile) allFiles.push(project.verifyTestFile);

  const uniqFiles = normalizeStringList(allFiles, 14);
  const uniqSymbols = normalizeStringList(allSymbols, 14);
  const defaultWhat = String(project?.descriptionPl || project?.title || "").trim().slice(0, 500);
  const defaultHow = [
    project?.doesItWorkPl || "",
    project?.verifyTestFile ? `Test odbiorczy: npx vitest run --maxWorkers=1 ${project.verifyTestFile}.` : "",
  ].filter(Boolean).join(" ").slice(0, 500) || "Autonomiczna checklista synchronizuje postęp z kodem, commitami Git i testami Vitest.";
  const defaultGuard = builtTitles.length > 0
    ? `Zbudowane elementy (${builtTitles.length}/${items.length}): ${builtTitles.slice(0, 3).join("; ")}. Lokalizacja: ${uniqFiles.slice(0, 4).join(", ")}. NIE twórz duplikatów tych modułów — rozbudowuj istniejące pliki.`
    : "";

  const prev = existing && typeof existing === "object" ? existing : {};
  const userEdited = prev.updatedBy === "user";
  const latestNote = Array.isArray(project?.confirmedNotes) && project.confirmedNotes[0]
    ? `[${project.confirmedNotes[0].statusBadge}] ${project.confirmedNotes[0].notePl}`
    : "";
  return {
    whatPl: (userEdited && prev.whatPl) ? prev.whatPl : (prev.whatPl || defaultWhat),
    whereFiles: (userEdited && Array.isArray(prev.whereFiles) && prev.whereFiles.length > 0)
      ? normalizeStringList(prev.whereFiles, 14)
      : normalizeStringList([...(Array.isArray(prev.whereFiles) ? prev.whereFiles : []), ...uniqFiles], 14),
    whereSymbols: (userEdited && Array.isArray(prev.whereSymbols) && prev.whereSymbols.length > 0)
      ? normalizeStringList(prev.whereSymbols, 14)
      : normalizeStringList([...(Array.isArray(prev.whereSymbols) ? prev.whereSymbols : []), ...uniqSymbols], 14),
    howItWorksPl: (userEdited && prev.howItWorksPl) ? prev.howItWorksPl : (defaultHow || prev.howItWorksPl || ""),
    doNotRebuildPl: (userEdited && prev.doNotRebuildPl) ? prev.doNotRebuildPl : (defaultGuard || prev.doNotRebuildPl || ""),
    userNotesPl: String(prev.userNotesPl || "").slice(0, 1200),
    supervisorNotesPl: String(prev.supervisorNotesPl || latestNote || "").slice(0, 800),
    lastCommitSha: prev.lastCommitSha || null,
    updatedAt: prev.updatedAt || nowIso,
    updatedBy: prev.updatedBy || "system",
  };
}

function extractKeywordsForDupCheck(text) {
  const words = foldPlText(text)
    .replace(/[^a-z0-9_]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS_PL.has(w));
  return new Set(words);
}

function buildDefaultProjects() {
  const now = new Date().toISOString();
  return [
    {
      id: "proj_voice_cinema_duplex",
      title: "Rozmowa na Żywo Cinema-Duplex i Polskie Komendy STT (0 ms)",
      descriptionPl:
        "Naturalna polska rozmowa głosowa (MarekNeural/Piper), bufor pre-roll 560 ms dla Jabra Link 370, " +
        "natychmiastowe wyciszenie głosu voice_stop bez echa TTS, tolerancja na błędy Whisper oraz spójny rytm dialogu.",
      custom: false,
      verifyTestFile: "tests/localToolCommands.punctuation.test.ts",
      createdAt: now,
      updatedAt: now,
      lastVerifiedAt: null,
      lastTestProbeOk: null,
      lastTestProbeAt: null,
      lastTestProbeSummaryPl: "",
      checklist: [
        {
          id: "vcd_preroll_pcm",
          kind: "module",
          titlePl: "Bufor kołowy Pre-Roll PCM 560 ms dla Jabra Link 370",
          prompt: "Utrzymuj ciągły bufor kołowy PCM 560 ms w src/lib/desktopWakeWord.ts bez ucinania początku wypowiedzi.",
          targetFiles: ["src/lib/desktopWakeWord.ts"],
          verifyTestFile: "",
          categoryId: null,
          linkedTaskIds: [],
          probe: {
            files: ["src/lib/desktopWakeWord.ts"],
            requiredPatterns: [{ file: "src/lib/desktopWakeWord.ts", pattern: "Float32PreRollRingBuffer" }],
          },
          status: "PENDING",
          progressPct: 0,
          evidencePl: "",
          manualConfirmedDone: false,
          verifiedAt: null,
        },
        {
          id: "vcd_voice_stop",
          kind: "module",
          titlePl: "Wyciszanie głosu voice_stop bez echa TTS i rozdział osobnych okien",
          prompt: "Zapewnij priorytetowe voice_stop przed filtrami negacji oraz flagę separate w open_module_window.",
          targetFiles: ["src/lib/localToolCommands.ts", "src/App.tsx"],
          verifyTestFile: "tests/localToolCommands.punctuation.test.ts",
          categoryId: null,
          linkedTaskIds: [],
          probe: {
            files: ["src/lib/localToolCommands.ts", "src/App.tsx"],
            requiredPatterns: [
              { file: "src/lib/localToolCommands.ts", pattern: "voice_stop" },
              { file: "src/App.tsx", pattern: "silentUiCmd" },
            ],
          },
          status: "PENDING",
          progressPct: 0,
          evidencePl: "",
          manualConfirmedDone: false,
          verifiedAt: null,
        },
        {
          id: "vcd_stt_synonyms",
          kind: "prompt",
          titlePl: "Polskie synonimy, literówki STT i ochrona przed zaprzeczeniami",
          prompt: "Rozbudowuj testy i reguły parsera głosowego bez duplikatów regex i martwych ogonków.",
          targetFiles: ["src/lib/localToolCommands.ts", "tests/localToolCommands.punctuation.test.ts"],
          verifyTestFile: "tests/localToolCommands.punctuation.test.ts",
          categoryId: "voice_pl_stt",
          linkedTaskIds: [],
          probe: {
            files: ["src/lib/localToolCommands.ts", "tests/localToolCommands.punctuation.test.ts"],
            requiredPatterns: [{ file: "src/lib/localToolCommands.ts", pattern: "parseLocalToolCommand" }],
          },
          status: "PENDING",
          progressPct: 0,
          evidencePl: "",
          manualConfirmedDone: false,
          verifiedAt: null,
        },
        {
          id: "vcd_cinema_duplex",
          kind: "module",
          titlePl: "Inteligencja rozmowy na żywo, persony i pamięć wypowiedzi",
          prompt: "Ulepszaj styl partnerski, kształtowanie polskiej wymowy TTS i płynność rozmowy na żywo.",
          targetFiles: ["src/lib/liveConversationIntelligence.ts", "tests/modalFirstAlwaysReadyBenchmark.test.ts"],
          verifyTestFile: "tests/modalFirstAlwaysReadyBenchmark.test.ts",
          categoryId: "live_dialogue_cinema_duplex",
          linkedTaskIds: [],
          probe: {
            files: ["src/lib/liveConversationIntelligence.ts"],
            requiredPatterns: [
              { file: "src/lib/liveConversationIntelligence.ts", pattern: "buildLiveConversationPrompt" },
              { file: "src/lib/liveConversationIntelligence.ts", pattern: "autoCaptureLiveMemoryFact" },
            ],
          },
          status: "PENDING",
          progressPct: 0,
          evidencePl: "",
          manualConfirmedDone: false,
          verifiedAt: null,
        },
        {
          id: "vcd_harmony_bridges",
          kind: "wish",
          titlePl: "Mosty harmonii komend głosowych z powłoką App.tsx",
          prompt: "Utrzymuj 100% parzystości wszystkich typów ui_command między parserem a App.tsx.",
          targetFiles: ["src/lib/localToolCommands.ts", "tests/localToolCommands.punctuation.test.ts"],
          verifyTestFile: "tests/localToolCommands.punctuation.test.ts",
          categoryId: "system_harmony_bridges",
          linkedTaskIds: [],
          probe: {
            files: ["src/lib/localToolCommands.ts", "src/App.tsx"],
            requiredPatterns: [{ file: "src/App.tsx", pattern: "uiAct.type ===" }],
          },
          status: "PENDING",
          progressPct: 0,
          evidencePl: "",
          manualConfirmedDone: false,
          verifiedAt: null,
        },
      ],
      confirmedNotes: [],
      whatIsDonePl: "",
      doesItWorkPl: "",
      whatIsLeftPl: "",
      workingStatus: "IN_BUILD",
      overallProgressPct: 0,
    },
    {
      id: "proj_forge_autonomous_workbench",
      title: "Autonomiczna Kuźnia JARVIS Forge 24/7 i Silnik Harmonii",
      descriptionPl:
        "Osobne okno desktopowe Forge, start 1-klikiem, Radar i Diff +/- na żywo, Rentgen Zmian X-Ray z bezpiecznym cofaniem, " +
        "Silnik Myślenia Celowościowego („Po co i z czym”), 5-regułowa Bramka Anty-Slopu, Hot-Sync do dist/ oraz Apex Paid Omni-Router.",
      custom: false,
      verifyTestFile: "tests/forgeArchitectureHarmony.test.ts",
      createdAt: now,
      updatedAt: now,
      lastVerifiedAt: null,
      lastTestProbeOk: null,
      lastTestProbeAt: null,
      lastTestProbeSummaryPl: "",
      checklist: [
        {
          id: "faw_command_deck",
          kind: "module",
          titlePl: "Kokpit 1-klik z Radarem na żywo i podglądem zmian (+/-)",
          prompt: "Wyświetlaj start autonomiczny, aktywny krok, myśl architektoniczną oraz diff zmian w pierwszym oknie.",
          targetFiles: ["src/components/forge/ForgeLiveCommandDeck.tsx"],
          verifyTestFile: "tests/jarvisForgeSovereignWorkbench.test.ts",
          categoryId: null,
          linkedTaskIds: [],
          probe: {
            files: ["src/components/forge/ForgeLiveCommandDeck.tsx"],
            requiredPatterns: [
              { file: "src/components/forge/ForgeLiveCommandDeck.tsx", pattern: "forge-primary-command-deck" },
              { file: "src/components/forge/ForgeLiveCommandDeck.tsx", pattern: "forge-harmony-thought-box" },
            ],
          },
          status: "PENDING",
          progressPct: 0,
          evidencePl: "",
          manualConfirmedDone: false,
          verifiedAt: null,
        },
        {
          id: "faw_xray_timemachine",
          kind: "module",
          titlePl: "Pionierski Rentgen Zmian X-Ray i Wehikuł Czasu Git 1-klik",
          prompt: "Bezpieczny revert 1-klik ograniczony wyłącznie do commitów chore(forge-24x7).",
          targetFiles: ["forge/self-heal-watchdog.mjs"],
          verifyTestFile: "tests/forgeNonstopQueueAndSelfHeal.test.ts",
          categoryId: null,
          linkedTaskIds: [],
          probe: {
            files: ["forge/self-heal-watchdog.mjs"],
            requiredPatterns: [{ file: "forge/self-heal-watchdog.mjs", pattern: "safeRevertForgeCommit" }],
          },
          status: "PENDING",
          progressPct: 0,
          evidencePl: "",
          manualConfirmedDone: false,
          verifiedAt: null,
        },
        {
          id: "faw_harmony_engine",
          kind: "module",
          titlePl: "Silnik Harmonii („Po co i z czym”), 5-regułowa Bramka Anty-Slopu i tsc -b",
          prompt: "Blokuj osierocone pliki, usunięte eksporty, powielone regexy, ogonki po foldBasicPl i rozjazd ui_command.",
          targetFiles: ["forge/architecture-harmony.mjs"],
          verifyTestFile: "tests/forgeArchitectureHarmony.test.ts",
          categoryId: null,
          linkedTaskIds: [],
          probe: {
            files: ["forge/architecture-harmony.mjs"],
            requiredPatterns: [{ file: "forge/architecture-harmony.mjs", pattern: "validateArchitecturalHarmony" }],
          },
          status: "PENDING",
          progressPct: 0,
          evidencePl: "",
          manualConfirmedDone: false,
          verifiedAt: null,
        },
        {
          id: "faw_live_hotsync",
          kind: "module",
          titlePl: "Ciągły Hot-Sync zmian src/ do żywego okna JARVIS (dist/)",
          prompt: "Po każdym zatwierdzonym commicie w src/ przebudowuj dist/ i wyświetl pigułkę aktualizacji.",
          targetFiles: ["forge/architecture-harmony.mjs", "src/App.tsx"],
          verifyTestFile: "tests/forgeArchitectureHarmony.test.ts",
          categoryId: null,
          linkedTaskIds: [],
          probe: {
            files: ["forge/architecture-harmony.mjs", "src/App.tsx"],
            requiredPatterns: [
              { file: "forge/architecture-harmony.mjs", pattern: "createLiveJarvisBundleSyncer" },
              { file: "src/App.tsx", pattern: "jarvis-live-upgrade-pill" },
            ],
          },
          status: "PENDING",
          progressPct: 0,
          evidencePl: "",
          manualConfirmedDone: false,
          verifiedAt: null,
        },
        {
          id: "faw_apex_router_resilience",
          kind: "wish",
          titlePl: "Przełącznik Sovereign Apex Paid / Ultra Omni-Router i testy parserów",
          prompt: "Zachowaj bezpieczny domyślny tryb 0,00 PLN oraz podgląd Rady 4 Mózgów Frontier.",
          targetFiles: ["forge/providers.mjs", "tests/forgeParserEdgeCases.test.ts"],
          verifyTestFile: "tests/forgeParserEdgeCases.test.ts",
          categoryId: "forge_resilience_tests",
          linkedTaskIds: [],
          probe: {
            files: ["forge/providers.mjs", "tests/forgeParserEdgeCases.test.ts"],
            requiredPatterns: [{ file: "forge/providers.mjs", pattern: "resolveApexFrontierCascade" }],
          },
          status: "PENDING",
          progressPct: 0,
          evidencePl: "",
          manualConfirmedDone: false,
          verifiedAt: null,
        },
      ],
      confirmedNotes: [],
      whatIsDonePl: "",
      doesItWorkPl: "",
      whatIsLeftPl: "",
      workingStatus: "IN_BUILD",
      overallProgressPct: 0,
    },
    {
      id: "proj_resilience_self_heal_doctor",
      title: "Odporność na Błędy, Rotacja Limitów 0,00 PLN i ErrorDoctor",
      descriptionPl:
        "Samonaprawiająca się pula darmowych modeli z kwarantanną 402/404, checkpointem i automatycznym wznowieniem po resecie 429, " +
        "sejfem kluczy .env (0600) oraz czytelnymi polskimi diagnozami błędów w ErrorDoctor.",
      custom: false,
      verifyTestFile: "tests/forgeNonstopQueueAndSelfHeal.test.ts",
      createdAt: now,
      updatedAt: now,
      lastVerifiedAt: null,
      lastTestProbeOk: null,
      lastTestProbeAt: null,
      lastTestProbeSummaryPl: "",
      checklist: [
        {
          id: "rsd_env_vault",
          kind: "module",
          titlePl: "Sejf kluczy API .env (0600) i telemetria czasu resetu limitów",
          prompt: "Zapisuj klucze atomowo z uprawnieniami 0600 bez wycieku surowej wartości do UI.",
          targetFiles: ["forge/providers.mjs", "forge/server.mjs"],
          verifyTestFile: "tests/forgeNonstopQueueAndSelfHeal.test.ts",
          categoryId: null,
          linkedTaskIds: [],
          probe: {
            files: ["forge/providers.mjs", "forge/server.mjs"],
            requiredPatterns: [
              { file: "forge/providers.mjs", pattern: "getQuotaTelemetry" },
              { file: "forge/server.mjs", pattern: "/api/providers/save-key" },
            ],
          },
          status: "PENDING",
          progressPct: 0,
          evidencePl: "",
          manualConfirmedDone: false,
          verifiedAt: null,
        },
        {
          id: "rsd_watchdog",
          kind: "module",
          titlePl: "Watchdog samonaprawy repozytorium, Circuit Breaker 220 s i Pivot",
          prompt: "Czyść martwe blokady .git/index.lock i osierocone worktree, przełączaj modele przy błędzie.",
          targetFiles: ["forge/self-heal-watchdog.mjs", "forge/nonstop-autonomous-queue.mjs"],
          verifyTestFile: "tests/forgeNonstopQueueAndSelfHeal.test.ts",
          categoryId: null,
          linkedTaskIds: [],
          probe: {
            files: ["forge/self-heal-watchdog.mjs"],
            requiredPatterns: [{ file: "forge/self-heal-watchdog.mjs", pattern: "healRepoAndWorktrees" }],
          },
          status: "PENDING",
          progressPct: 0,
          evidencePl: "",
          manualConfirmedDone: false,
          verifiedAt: null,
        },
        {
          id: "rsd_error_doctor",
          kind: "prompt",
          titlePl: "Polska diagnostyka błędów HTTP, sieci i sprzętu w ErrorDoctor",
          prompt: "Rozszerzaj czytelne polskie diagnozy i akcje naprawcze bez ujawniania kluczy API.",
          targetFiles: ["src/lib/errorDoctor.ts", "tests/autoSetupAndReadiness.test.ts"],
          verifyTestFile: "tests/autoSetupAndReadiness.test.ts",
          categoryId: "error_doctor_self_heal",
          linkedTaskIds: [],
          probe: {
            files: ["src/lib/errorDoctor.ts"],
            requiredPatterns: [{ file: "src/lib/errorDoctor.ts", pattern: "diagnoseError" }],
          },
          status: "PENDING",
          progressPct: 0,
          evidencePl: "",
          manualConfirmedDone: false,
          verifiedAt: null,
        },
        {
          id: "rsd_router_tests",
          kind: "test_contract",
          titlePl: "Odporność routera modeli i limitów darmowych (testy kontraktowe)",
          prompt: "Utrzymuj 100% testów kwarantanny 402/404, parsowania Retry-After i blokady płatnych API.",
          targetFiles: ["tests/forgeQuotaResilience.test.ts"],
          verifyTestFile: "tests/forgeQuotaResilience.test.ts",
          categoryId: "provider_router_resilience",
          linkedTaskIds: [],
          probe: {
            files: ["tests/forgeQuotaResilience.test.ts"],
            requiredPatterns: [{ file: "tests/forgeQuotaResilience.test.ts", pattern: "describe" }],
          },
          status: "PENDING",
          progressPct: 0,
          evidencePl: "",
          manualConfirmedDone: false,
          verifiedAt: null,
        },
      ],
      confirmedNotes: [],
      whatIsDonePl: "",
      doesItWorkPl: "",
      whatIsLeftPl: "",
      workingStatus: "IN_BUILD",
      overallProgressPct: 0,
    },
    {
      id: "proj_security_es2019_ui",
      title: "Bezpieczeństwo Sekretów, Ergonomia UI i Kontrakt ES2019 / Zero-Blur",
      descriptionPl:
        "Zero wycieków kluczy w kodzie, logach i podprocesach (shell: false), pełna polska dostępność interfejsu Forge " +
        "oraz ścisła kompatybilność z ES2019 (Chrome 79 / Samsung S9) i stylami Zero-Blur CSS.",
      custom: false,
      verifyTestFile: "tests/jarvisForgeSovereignWorkbench.test.ts",
      createdAt: now,
      updatedAt: now,
      lastVerifiedAt: null,
      lastTestProbeOk: null,
      lastTestProbeAt: null,
      lastTestProbeSummaryPl: "",
      checklist: [
        {
          id: "seu_redaction",
          kind: "module",
          titlePl: "Izolacja środowiska podprocesów i redakcja sekretów redactDeep",
          prompt: "Chronisz środowisko przed wyciekiem sekretów oraz sprawdzasz wzorce prompt injection.",
          targetFiles: ["forge/security.mjs", "tests/jarvisForgePhase2Hardening.test.ts"],
          verifyTestFile: "tests/jarvisForgePhase2Hardening.test.ts",
          categoryId: "security_redaction",
          linkedTaskIds: [],
          probe: {
            files: ["forge/security.mjs"],
            requiredPatterns: [
              { file: "forge/security.mjs", pattern: "sanitizeChildEnv" },
              { file: "forge/security.mjs", pattern: "redactDeep" },
            ],
          },
          status: "PENDING",
          progressPct: 0,
          evidencePl: "",
          manualConfirmedDone: false,
          verifiedAt: null,
        },
        {
          id: "seu_es2019_guard",
          kind: "test_contract",
          titlePl: "Strażnik kompatybilności ES2019 i stylów Zero-Blur CSS",
          prompt: "Utrzymuj brak lookbehind, unicode escapes, replaceAll oraz backdrop-filter blur.",
          targetFiles: ["tests/s9RegexGuard.test.ts", "src/styles/forgeMatrixFoundry.css"],
          verifyTestFile: "tests/jarvisForgeSovereignWorkbench.test.ts",
          categoryId: null,
          linkedTaskIds: [],
          probe: {
            files: ["tests/s9RegexGuard.test.ts", "src/styles/forgeMatrixFoundry.css"],
            requiredPatterns: [{ file: "src/styles/forgeMatrixFoundry.css", pattern: "--smw-accent" }],
          },
          status: "PENDING",
          progressPct: 0,
          evidencePl: "",
          manualConfirmedDone: false,
          verifiedAt: null,
        },
        {
          id: "seu_a11y_polish",
          kind: "prompt",
          titlePl: "Dostępność aria-label, polszczyzna i ergonomia paneli Forge",
          prompt: "Dopracowuj stany puste, etykiety dostępności, rozmiary przycisków dotykowych i kontrast.",
          targetFiles: ["src/components/forge/ForgeEvolutionCenter.tsx", "tests/jarvisForgeSovereignWorkbench.test.ts"],
          verifyTestFile: "tests/jarvisForgeSovereignWorkbench.test.ts",
          categoryId: "ui_a11y_polish",
          linkedTaskIds: [],
          probe: {
            files: ["src/components/forge/ForgeEvolutionCenter.tsx"],
            requiredPatterns: [{ file: "src/components/forge/ForgeEvolutionCenter.tsx", pattern: "export default function" }],
          },
          status: "PENDING",
          progressPct: 0,
          evidencePl: "",
          manualConfirmedDone: false,
          verifiedAt: null,
        },
        {
          id: "seu_state_hygiene",
          kind: "prompt",
          titlePl: "Higiena stanu, odporny JSON i bezpieczne migracje konfiguracji",
          prompt: "Zapewnij ochronę przed uszkodzonym JSON, stabilne formatowanie liczb i politykę zero_cost.",
          targetFiles: ["tests/stateResilienceHygiene.test.ts"],
          verifyTestFile: "tests/stateResilienceHygiene.test.ts",
          categoryId: "code_hygiene_types",
          linkedTaskIds: [],
          probe: {
            files: ["tests/stateResilienceHygiene.test.ts"],
            requiredPatterns: [{ file: "tests/stateResilienceHygiene.test.ts", pattern: "describe" }],
          },
          status: "PENDING",
          progressPct: 0,
          evidencePl: "",
          manualConfirmedDone: false,
          verifiedAt: null,
        },
      ],
      confirmedNotes: [],
      whatIsDonePl: "",
      doesItWorkPl: "",
      whatIsLeftPl: "",
      workingStatus: "IN_BUILD",
      overallProgressPct: 0,
    },
    {
      id: "proj_memory_knowledge_ubuntu",
      title: "Pamięć Kognitywna, FTS5, Wiedza Offline i Ubuntu Desktop",
      descriptionPl:
        "Współdzielony singleton pamięci kognitywnej i graf faktów, odporne polskie wyszukiwanie FTS5, " +
        "baza wiedzy inżynierskiej offline (0 tokenów) oraz bezpieczne refleksy systemowe Ubuntu / X11.",
      custom: false,
      verifyTestFile: "tests/forgeKnowledgePackChecks.test.ts",
      createdAt: now,
      updatedAt: now,
      lastVerifiedAt: null,
      lastTestProbeOk: null,
      lastTestProbeAt: null,
      lastTestProbeSummaryPl: "",
      checklist: [
        {
          id: "mku_singleton_graph",
          kind: "module",
          titlePl: "Singleton pamięci kognitywnej i graf faktów podmiot -> relacja -> obiekt",
          prompt: "Eliminuj wyścigi zapisu RAM vs dysk i utrzymuj automatyczne łączenie faktów przez Nadzorcę.",
          targetFiles: ["forge/memory.mjs"],
          verifyTestFile: "tests/forgeNonstopQueueAndSelfHeal.test.ts",
          categoryId: null,
          linkedTaskIds: [],
          probe: {
            files: ["forge/memory.mjs"],
            requiredPatterns: [
              { file: "forge/memory.mjs", pattern: "MEMORY_INSTANCES" },
              { file: "forge/memory.mjs", pattern: "recordFactLink" },
            ],
          },
          status: "PENDING",
          progressPct: 0,
          evidencePl: "",
          manualConfirmedDone: false,
          verifiedAt: null,
        },
        {
          id: "mku_fts5_search",
          kind: "prompt",
          titlePl: "Polska normalizacja wyszukiwania i ochrona zapytań FTS5",
          prompt: "Weryfikuj składanie polskich znaków, neutralizację AND/OR/NOT oraz stabilne sortowanie wyników.",
          targetFiles: ["tests/polishSearchNormalization.test.ts"],
          verifyTestFile: "tests/polishSearchNormalization.test.ts",
          categoryId: "memory_and_search",
          linkedTaskIds: [],
          probe: {
            files: ["tests/polishSearchNormalization.test.ts"],
            requiredPatterns: [{ file: "tests/polishSearchNormalization.test.ts", pattern: "describe" }],
          },
          status: "PENDING",
          progressPct: 0,
          evidencePl: "",
          manualConfirmedDone: false,
          verifiedAt: null,
        },
        {
          id: "mku_ubuntu_reflexes",
          kind: "prompt",
          titlePl: "Bezpieczne refleksy systemowe Ubuntu / X11 / audio",
          prompt: "Rozbudowuj testy bezpieczeństwa okien X11, ochrony haseł i zakresów głośności audio.",
          targetFiles: ["tests/ubuntuReflexSafety.test.ts"],
          verifyTestFile: "tests/ubuntuReflexSafety.test.ts",
          categoryId: "desktop_ubuntu_reflexes",
          linkedTaskIds: [],
          probe: {
            files: ["tests/ubuntuReflexSafety.test.ts"],
            requiredPatterns: [{ file: "tests/ubuntuReflexSafety.test.ts", pattern: "describe" }],
          },
          status: "PENDING",
          progressPct: 0,
          evidencePl: "",
          manualConfirmedDone: false,
          verifiedAt: null,
        },
        {
          id: "mku_offline_knowledge",
          kind: "prompt",
          titlePl: "Inżynierska baza wiedzy offline i przewodnik doboru modeli",
          prompt: "Utrzymuj aktualne wzorce 2026 bez wycofanych usług i bez sekretów w bazach wiedzy.",
          targetFiles: ["forge/coding-knowledge.mjs", "tests/forgeKnowledgePackChecks.test.ts"],
          verifyTestFile: "tests/forgeKnowledgePackChecks.test.ts",
          categoryId: "offline_engineering_knowledge",
          linkedTaskIds: [],
          probe: {
            files: ["forge/coding-knowledge.mjs", "tests/forgeKnowledgePackChecks.test.ts"],
            requiredPatterns: [{ file: "forge/coding-knowledge.mjs", pattern: "export" }],
          },
          status: "PENDING",
          progressPct: 0,
          evidencePl: "",
          manualConfirmedDone: false,
          verifiedAt: null,
        },
      ],
      confirmedNotes: [],
      whatIsDonePl: "",
      doesItWorkPl: "",
      whatIsLeftPl: "",
      workingStatus: "IN_BUILD",
      overallProgressPct: 0,
    },
  ];
}

function runVitestProbeAsync(repoRoot, verifyTestFile) {
  return new Promise((resolve) => {
    const cleanRel = String(verifyTestFile || "").replace(/\\/g, "/").replace(/^\.\//, "").trim();
    if (!cleanRel || cleanRel.includes("..") || path.isAbsolute(cleanRel)) {
      resolve({ ok: false, summaryPl: "Nieprawidłowa ścieżka pliku testowego." });
      return;
    }
    const abs = path.join(repoRoot, cleanRel);
    if (!fs.existsSync(abs)) {
      resolve({ ok: false, summaryPl: `Brak pliku testowego ${cleanRel}.` });
      return;
    }
    const bin = resolveFastLocalBin(repoRoot, "vitest");
    execFile(
      bin.cmd,
      [...bin.prefixArgs, "run", "--maxWorkers=1", cleanRel],
      {
        cwd: repoRoot,
        env: sanitizeChildEnv(process.env),
        timeout: 60_000,
        maxBuffer: 1_500_000,
      },
      (err, stdout, stderr) => {
        const ansiRe = new RegExp(String.fromCharCode(27) + "\\[[0-9;]*m", "g");
        const out = `${String(stdout || "")}\n${String(stderr || "")}`.replace(ansiRe, "").trim();
        if (!err) {
          const matchLine = out.split(/\r?\n/).find((l) => /Tests\s+\d+\s+passed/i.test(l)) || "Wszystkie asercje przeszły.";
          resolve({ ok: true, summaryPl: `PASS (${cleanRel}): ${matchLine.trim().slice(0, 140)}` });
        } else {
          const failLine = out.split(/\r?\n/).find((l) => /FAIL|AssertionError|Error:/i.test(l)) || err.message;
          resolve({ ok: false, summaryPl: `FAIL (${cleanRel}): ${String(failLine).trim().slice(0, 140)}` });
        }
      },
    );
  });
}

function evaluateCodeProbe(repoRoot, probe) {
  if (!probe || (!Array.isArray(probe.files) && !Array.isArray(probe.requiredPatterns))) {
    return { hasProbe: false, passed: false, ratio: 0, matchedFiles: [], missingFiles: [], missingPatterns: [] };
  }
  const files = Array.isArray(probe.files) ? probe.files : [];
  const patterns = Array.isArray(probe.requiredPatterns) ? probe.requiredPatterns : [];
  const matchedFiles = [];
  const missingFiles = [];
  const fileContents = new Map();

  for (const rel of files) {
    const abs = path.join(repoRoot, rel);
    if (fs.existsSync(abs)) {
      matchedFiles.push(rel);
      try {
        fileContents.set(rel, fs.readFileSync(abs, "utf8"));
      } catch {
        fileContents.set(rel, "");
      }
    } else {
      missingFiles.push(rel);
    }
  }

  const missingPatterns = [];
  let matchedPatterns = 0;
  for (const req of patterns) {
    const rel = String(req?.file || "");
    const pat = String(req?.pattern || "");
    if (!rel || !pat) continue;
    let txt = fileContents.get(rel);
    if (txt === undefined) {
      const abs = path.join(repoRoot, rel);
      try {
        txt = fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : "";
      } catch {
        txt = "";
      }
      fileContents.set(rel, txt);
    }
    if (txt.includes(pat)) matchedPatterns += 1;
    else missingPatterns.push(`${rel}:${pat}`);
  }

  const totalChecks = files.length + patterns.length;
  const passedChecks = matchedFiles.length + matchedPatterns;
  const ratio = totalChecks > 0 ? passedChecks / totalChecks : 0;
  return {
    hasProbe: totalChecks > 0,
    passed: totalChecks > 0 && passedChecks === totalChecks,
    ratio,
    matchedFiles,
    missingFiles,
    missingPatterns,
  };
}

function appendConfirmedNote(project, { milestoneKey, authorPl, statusBadge, notePl, evidencePl = "" }) {
  if (!Array.isArray(project.confirmedNotes)) project.confirmedNotes = [];
  const key = String(milestoneKey || "").trim().slice(0, 140);
  if (key && project.confirmedNotes.some((n) => n.milestoneKey === key)) {
    return false;
  }
  const cleanNote = String(redactDeep(String(notePl || "")).value || "").trim().slice(0, 360);
  if (!cleanNote) return false;
  project.confirmedNotes.unshift({
    id: `CN-${shortHash(`${project.id}|${key || cleanNote}|${Date.now()}`, 8)}`,
    milestoneKey: key || `note_${Date.now()}`,
    at: new Date().toISOString(),
    authorPl: String(authorPl || "Agent Kontrolujący (Nadzorca)").slice(0, 90),
    statusBadge: String(statusBadge || "POTWIERDZONE").slice(0, 32),
    notePl: cleanNote,
    evidencePl: String(redactDeep(String(evidencePl || "")).value || "").slice(0, 220),
  });
  if (project.confirmedNotes.length > MAX_NOTES_PER_PROJECT) {
    project.confirmedNotes = project.confirmedNotes.slice(0, MAX_NOTES_PER_PROJECT);
  }
  return true;
}

function extractChecklistLines(descriptionPl, explicitItems) {
  if (Array.isArray(explicitItems) && explicitItems.length > 0) {
    return explicitItems
      .map((x) => (typeof x === "string" ? { titlePl: x.trim(), kind: "wish" } : x))
      .filter((x) => x && String(x.titlePl || "").trim().length >= 3)
      .slice(0, 12);
  }
  const raw = String(descriptionPl || "").trim();
  const split = raw
    .split(/[\r\n;]+/)
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter((line) => line.length >= 5);
  if (split.length >= 2) {
    return split.slice(0, 10).map((t) => ({ titlePl: t.slice(0, 140), kind: "wish" }));
  }
  const baseTitle = raw.slice(0, 110) || "Realizacja celu projektu";
  return [
    { titlePl: `Implementacja: ${baseTitle}`, kind: "wish" },
    { titlePl: "Weryfikacja testami i potwierdzenie przez Agenta Kontrolującego", kind: "test_contract" },
  ];
}

function safeExtractJson(text) {
  const raw = String(text || "").trim();
  if (!raw) return null;
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const cand = fenced ? fenced[1].trim() : raw;
  const first = cand.indexOf("{");
  const last = cand.lastIndexOf("}");
  if (first < 0 || last <= first) return null;
  try {
    return JSON.parse(cand.slice(first, last + 1));
  } catch {
    return null;
  }
}

export function createProjectsLedger({ repoRoot, memory = null } = {}) {
  const root = path.resolve(repoRoot || process.cwd());
  const statePath = path.join(root, STATE_REL_PATH);
  const digestPath = path.join(root, DIGEST_REL_PATH);
  const cacheKey = path.resolve(statePath);

  if (PROJECTS_LEDGER_INSTANCES.has(cacheKey)) {
    return PROJECTS_LEDGER_INSTANCES.get(cacheKey);
  }

  let state = {
    schemaVersion: SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    lastControlledReviewAt: null,
    projects: buildDefaultProjects(),
  };

  try {
    if (fs.existsSync(statePath)) {
      const parsed = JSON.parse(fs.readFileSync(statePath, "utf8"));
      if (parsed && Array.isArray(parsed.projects) && parsed.projects.length > 0) {
        const defaults = buildDefaultProjects();
        const existingById = new Map(parsed.projects.map((p) => [p.id, p]));
        const mergedBuiltins = defaults.map((def) => {
          const prev = existingById.get(def.id);
          if (!prev) return def;
          const prevItemById = new Map((Array.isArray(prev.checklist) ? prev.checklist : []).map((it) => [it.id, it]));
          const mergedChecklist = def.checklist.map((dit) => {
            const pit = prevItemById.get(dit.id);
            if (!pit) return dit;
            return {
              ...dit,
              linkedTaskIds: Array.isArray(pit.linkedTaskIds) ? pit.linkedTaskIds : dit.linkedTaskIds,
              manualConfirmedDone: Boolean(pit.manualConfirmedDone),
              status: pit.status || dit.status,
              progressPct: Number.isFinite(Number(pit.progressPct)) ? Number(pit.progressPct) : dit.progressPct,
              evidencePl: pit.evidencePl || dit.evidencePl,
              verifiedAt: pit.verifiedAt || null,
              notebook: pit.notebook || null,
            };
          });
          // Zachowaj dopisane przez użytkownika własne punkty checklisty wewnątrz projektu wbudowanego
          const builtinIds = new Set(def.checklist.map((x) => x.id));
          for (const pit of Array.isArray(prev.checklist) ? prev.checklist : []) {
            if (pit && pit.id && !builtinIds.has(pit.id)) mergedChecklist.push(pit);
          }
          return {
            ...def,
            ...prev,
            title: prev.title || def.title,
            descriptionPl: prev.descriptionPl || def.descriptionPl,
            checklist: mergedChecklist,
            confirmedNotes: Array.isArray(prev.confirmedNotes) ? prev.confirmedNotes : [],
          };
        });
        const builtinProjIds = new Set(defaults.map((x) => x.id));
        const customProjects = parsed.projects.filter((p) => p && p.id && !builtinProjIds.has(p.id));
        state = {
          schemaVersion: SCHEMA_VERSION,
          updatedAt: parsed.updatedAt || new Date().toISOString(),
          lastControlledReviewAt: parsed.lastControlledReviewAt || null,
          projects: [...customProjects, ...mergedBuiltins],
        };
      }
    }
  } catch { /* fallback to defaults */ }

  const exportMarkdownDigest = () => {
    try {
      const lines = [
        "# JARVIS Forge — Status Projektów i Autonomicznych Checklist",
        "",
        `> Ostatnia aktualizacja: \`${state.updatedAt}\` · Ostatni odbiór Nadzorcy: \`${state.lastControlledReviewAt || "oczekuje"}\``,
        "",
      ];
      for (const p of state.projects) {
        const pBadge = p.statusBadgeLabelPl || p.workingStatus;
        lines.push(`## ${p.title} (${p.overallProgressPct || 0}% · \`${p.statusBadgeTier || p.workingStatus}\` — ${pBadge})`);
        lines.push(`- **Cel:** ${p.descriptionPl}`);
        lines.push(`- **Co zrobione:** ${p.whatIsDonePl}`);
        lines.push(`- **Czy działa:** ${p.doesItWorkPl}`);
        lines.push(`- **Co do zrobienia:** ${p.whatIsLeftPl}`);
        if (p.notebook) {
          lines.push("### 📓 Notatnik projektu (Co · Gdzie · Jak · Zakaz budowania 2×)");
          if (p.notebook.whatPl) lines.push(`- **Co:** ${p.notebook.whatPl}`);
          if (Array.isArray(p.notebook.whereFiles) && p.notebook.whereFiles.length > 0) {
            lines.push(`- **Gdzie (pliki):** ${p.notebook.whereFiles.join(", ")}`);
          }
          if (Array.isArray(p.notebook.whereSymbols) && p.notebook.whereSymbols.length > 0) {
            lines.push(`- **Gdzie (symbole):** ${p.notebook.whereSymbols.join(", ")}`);
          }
          if (p.notebook.howItWorksPl) lines.push(`- **Jak działa:** ${p.notebook.howItWorksPl}`);
          if (p.notebook.doNotRebuildPl) lines.push(`- **🛡 Nie buduj 2×:** ${p.notebook.doNotRebuildPl}`);
          if (p.notebook.userNotesPl) lines.push(`- **Notatka właściciela:** ${p.notebook.userNotesPl}`);
          if (p.notebook.supervisorNotesPl) lines.push(`- **Notatka Nadzorcy:** ${p.notebook.supervisorNotesPl}`);
        }
        lines.push("### Checklista");
        for (const it of p.checklist || []) {
          const icon = it.status === "VERIFIED_DONE" ? "✅" : it.status === "IN_PROGRESS_PARTIAL" ? "🌗" : it.status === "NEEDS_FIX" ? "⚠" : "⬜";
          const iGuard = it.alreadyBuiltGuard ? " · 🛡NIE_BUDUJ_2X" : "";
          lines.push(`- ${icon} **[${it.kind} · ${it.statusBadgeTier || it.status}${iGuard}]** ${it.titlePl} (${it.progressPct || 0}%)${it.evidencePl ? ` — *${it.evidencePl}*` : ""}`);
          if (it.notebook?.userNotesPl) {
            lines.push(`  - Notatka właściciela: ${it.notebook.userNotesPl}`);
          }
        }
        if (Array.isArray(p.confirmedNotes) && p.confirmedNotes.length > 0) {
          lines.push("### Potwierdzone notatki Agenta Kontrolującego");
          for (const n of p.confirmedNotes.slice(0, 6)) {
            lines.push(`- **[${n.statusBadge}]** ${n.notePl} (\`${n.at}\`)`);
          }
        }
        lines.push("");
      }
      atomicWriteFile(digestPath, String(redactDeep(lines.join("\n")).value || ""), { mode: 0o600 });
    } catch { /* ignore digest errors */ }
  };

  const persist = () => {
    state.updatedAt = new Date().toISOString();
    const safe = redactDeep(state).value;
    atomicWriteFile(statePath, JSON.stringify(safe, null, 2) + "\n", { mode: 0o600 });
    exportMarkdownDigest();
  };

  function reconcileWithQueueAndRepo({ queueTasks = [] } = {}) {
    const tasks = Array.isArray(queueTasks) ? queueTasks : [];
    const taskById = new Map(tasks.map((t) => [t.id, t]));
    const tasksByCat = new Map();
    for (const t of tasks) {
      if (!t || !t.category) continue;
      if (!tasksByCat.has(t.category)) tasksByCat.set(t.category, []);
      tasksByCat.get(t.category).push(t);
    }

    let newlyConfirmedCount = 0;
    const nowIso = new Date().toISOString();

    for (const project of state.projects) {
      const doneLabels = [];
      const partialLabels = [];
      const leftLabels = [];
      const issueLabels = [];
      let sumPct = 0;

      for (const item of project.checklist || []) {
        const prevStatus = item.status;
        const probeRes = evaluateCodeProbe(root, item.probe);
        const linked = (Array.isArray(item.linkedTaskIds) ? item.linkedTaskIds : [])
          .map((id) => taskById.get(id))
          .filter(Boolean);
        const catTasks = item.categoryId ? (tasksByCat.get(item.categoryId) || []) : [];

        let nextStatus = "PENDING";
        let nextPct = 0;
        const evidenceParts = [];

        if (linked.length > 0) {
          const done = linked.filter((t) => t.status === "COMPLETED");
          const ready = linked.filter((t) => t.status === "READY_TO_APPLY");
          const runningNow = linked.filter((t) => t.status === "RUNNING");
          const skipped = linked.filter((t) => t.status === "SKIPPED_SAFE");
          const shas = done.map((t) => t.lastCommitSha).filter(Boolean);

          if (done.length === linked.length) {
            nextStatus = "VERIFIED_DONE";
            nextPct = 100;
            evidenceParts.push(`Ukończono ${done.length}/${linked.length} zadań${shas.length ? ` (commit: ${shas.slice(0, 3).join(", ")})` : ""}`);
          } else if (done.length > 0 || ready.length > 0 || runningNow.length > 0) {
            nextStatus = "IN_PROGRESS_PARTIAL";
            const rawPct = Math.round(((done.length + ready.length * 0.65 + runningNow.length * 0.3) / linked.length) * 100);
            nextPct = Math.max(15, Math.min(95, rawPct));
            evidenceParts.push(`Postęp zadań: ${done.length}/${linked.length} gotowe${runningNow.length ? `, ${runningNow.length} w toku` : ""}${ready.length ? `, ${ready.length} w Worktree` : ""}`);
          } else if (skipped.length === linked.length) {
            nextStatus = "NEEDS_FIX";
            nextPct = probeRes.hasProbe && probeRes.passed ? 50 : 10;
            evidenceParts.push(`Zadanie pominięte bezpiecznie: ${String(skipped[0]?.lastError || "wymaga korekty").slice(0, 90)}`);
          } else {
            nextStatus = probeRes.passed ? "IN_PROGRESS_PARTIAL" : "PENDING";
            nextPct = probeRes.passed ? 50 : 0;
            evidenceParts.push(`W kolejce 24/7: ${linked.length} zadań oczekujących`);
          }
        } else if (item.categoryId && catTasks.length > 0) {
          const done = catTasks.filter((t) => t.status === "COMPLETED");
          const ready = catTasks.filter((t) => t.status === "READY_TO_APPLY");
          const runningNow = catTasks.filter((t) => t.status === "RUNNING");
          const shas = done.map((t) => t.lastCommitSha).filter(Boolean);
          const baseCodeShare = probeRes.passed ? 50 : Math.round(probeRes.ratio * 40);
          const catShare = Math.round(((done.length + ready.length * 0.5) / catTasks.length) * 50);

          if (done.length === catTasks.length && (!probeRes.hasProbe || probeRes.passed)) {
            nextStatus = "VERIFIED_DONE";
            nextPct = 100;
            evidenceParts.push(`Moduł i wszystkie zadania kategorii ukończone (${done.length}/${catTasks.length})`);
          } else if (done.length > 0 || ready.length > 0 || runningNow.length > 0 || probeRes.passed) {
            nextStatus = "IN_PROGRESS_PARTIAL";
            nextPct = Math.max(probeRes.passed ? 50 : 15, Math.min(98, baseCodeShare + catShare));
            if (probeRes.passed) {
              evidenceParts.push(`Rdzeń modułu działa (${probeRes.matchedFiles.join(", ")})`);
            }
            evidenceParts.push(`Kolejka 24/7: ${done.length}/${catTasks.length} ulepszeń${ready.length ? `, ${ready.length} gotowe w Worktree` : ""}${runningNow.length ? `, ${runningNow.length} w toku` : ""}`);
            if (shas.length > 0) evidenceParts.push(`commity: ${shas.slice(0, 3).join(", ")}`);
          } else {
            nextStatus = "PENDING";
            nextPct = baseCodeShare;
            evidenceParts.push(`Czeka w kolejce 24/7 (${catTasks.length} zadań)`);
          }
        } else if (probeRes.hasProbe) {
          if (probeRes.passed) {
            nextStatus = "VERIFIED_DONE";
            nextPct = 100;
            evidenceParts.push(`Potwierdzono w kodzie: ${probeRes.matchedFiles.join(", ")}`);
          } else if (probeRes.ratio > 0) {
            nextStatus = "IN_PROGRESS_PARTIAL";
            nextPct = Math.max(10, Math.round(probeRes.ratio * 90));
            const miss = [...probeRes.missingFiles, ...probeRes.missingPatterns].slice(0, 2);
            evidenceParts.push(`Częściowo obecne (brakuje: ${miss.join(", ")})`);
          } else {
            nextStatus = "PENDING";
            nextPct = 0;
            evidenceParts.push(`Nie wykryto jeszcze plików: ${(item.targetFiles || []).join(", ")}`);
          }
        }

        if (item.manualConfirmedDone && nextStatus !== "VERIFIED_DONE" && (!probeRes.hasProbe || probeRes.passed)) {
          nextStatus = "VERIFIED_DONE";
          nextPct = 100;
          evidenceParts.push("Potwierdzone przez właściciela / Nadzorcę");
        }

        item.status = nextStatus;
        item.progressPct = nextPct;
        item.evidencePl = evidenceParts.join(" · ");
        if (nextStatus === "VERIFIED_DONE") {
          item.verifiedAt = item.verifiedAt || nowIso;
          doneLabels.push(item.titlePl);
          if (prevStatus !== "VERIFIED_DONE") {
            const added = appendConfirmedNote(project, {
              milestoneKey: `done:${item.id}`,
              authorPl: "Auto-Kontroler Forge",
              statusBadge: "ODHACZONE 100%",
              notePl: `Potwierdzono ukończenie punktu: „${item.titlePl}”.`,
              evidencePl: item.evidencePl,
            });
            if (added) newlyConfirmedCount += 1;
          }
        } else if (nextStatus === "IN_PROGRESS_PARTIAL") {
          partialLabels.push(`${item.titlePl} (${nextPct}%)`);
          leftLabels.push(`${item.titlePl} (pozostało ${100 - nextPct}%)`);
        } else if (nextStatus === "NEEDS_FIX") {
          issueLabels.push(item.titlePl);
          leftLabels.push(`Naprawa: ${item.titlePl}`);
        } else {
          leftLabels.push(item.titlePl);
        }

        // Notuj nowe commity powiązane z zadaniem w kategorii
        const freshCommitTask = [...linked, ...catTasks].find((t) => t.status === "COMPLETED" && t.lastCommitSha);
        if (freshCommitTask && freshCommitTask.lastCommitSha) {
          const added = appendConfirmedNote(project, {
            milestoneKey: `commit:${item.id}:${freshCommitTask.lastCommitSha}`,
            authorPl: "Agent Kontrolujący (Git)",
            statusBadge: `COMMIT ${freshCommitTask.lastCommitSha}`,
            notePl: `Zweryfikowano i zapisano ulepszenie „${freshCommitTask.title}” w ramach punktu „${item.titlePl}”.`,
            evidencePl: `commit ${freshCommitTask.lastCommitSha}`,
          });
          if (added) newlyConfirmedCount += 1;
        }

        const itemMeta = computeItemStatusMeta(item, project);
        item.statusBadgeTier = itemMeta.statusBadgeTier;
        item.statusBadgeLabelPl = itemMeta.statusBadgeLabelPl;
        item.alreadyBuiltGuard = itemMeta.alreadyBuiltGuard;
        item.notebook = buildDefaultNotebookForItem(item, project, item.notebook);
        if (freshCommitTask && freshCommitTask.lastCommitSha) {
          item.notebook.lastCommitSha = freshCommitTask.lastCommitSha;
        }
        if (item.notebook.updatedBy !== "user" && item.evidencePl) {
          item.notebook.supervisorNotesPl = String(redactDeep(item.evidencePl).value || "").slice(0, 500);
        }

        sumPct += nextPct;
      }

      const count = Math.max(1, (project.checklist || []).length);
      const overallPct = Math.round(sumPct / count);
      project.overallProgressPct = overallPct;

      if (issueLabels.length > 0 || project.lastTestProbeOk === false) {
        project.workingStatus = "ISSUE_DETECTED";
      } else if (overallPct >= 75 || (project.lastTestProbeOk === true && doneLabels.length >= 1)) {
        project.workingStatus = "WORKS_VERIFIED";
      } else if (overallPct >= 35 || doneLabels.length > 0 || partialLabels.length > 0) {
        project.workingStatus = "PARTIAL_WORKS";
      } else {
        project.workingStatus = "IN_BUILD";
      }

      const projMeta = computeProjectStatusMeta(project);
      project.statusBadgeTier = projMeta.statusBadgeTier;
      project.statusBadgeLabelPl = projMeta.statusBadgeLabelPl;
      project.alreadyBuiltGuard = projMeta.alreadyBuiltGuard;

      project.whatIsDonePl = doneLabels.length > 0
        ? `Odhaczone (${doneLabels.length}/${project.checklist.length}): ${doneLabels.slice(0, 3).join("; ")}${doneLabels.length > 3 ? ` (+${doneLabels.length - 3})` : ""}.`
        : partialLabels.length > 0
          ? `Wdrożone częściowo (${partialLabels.length}): ${partialLabels.slice(0, 2).join("; ")}.`
          : "Jeszcze brak odhaczonych punktów — czeka na start w kolejce 24/7.";

      if (project.lastTestProbeOk === true) {
        project.doesItWorkPl = `TAK — potwierdzone testem (${project.lastTestProbeSummaryPl}).`;
      } else if (project.lastTestProbeOk === false) {
        project.doesItWorkPl = `UWAGA — ostatnia sonda wykryła błąd (${project.lastTestProbeSummaryPl}).`;
      } else if (project.workingStatus === "WORKS_VERIFIED") {
        project.doesItWorkPl = `TAK — wszystkie kluczowe sondy kodu przechodzą (${overallPct}%).`;
      } else if (project.workingStatus === "PARTIAL_WORKS") {
        project.doesItWorkPl = `CZĘŚCIOWO DZIAŁA — rdzeń jest aktywny w repozytorium (${overallPct}%), trwa dalsze dopieszczanie w kolejce 24/7.`;
      } else {
        project.doesItWorkPl = "W BUDOWIE — czeka na realizację pierwszych modułów i testów.";
      }

      project.whatIsLeftPl = leftLabels.length > 0
        ? `Do dopięcia (${leftLabels.length}): ${leftLabels.slice(0, 3).join("; ")}${leftLabels.length > 3 ? ` (+${leftLabels.length - 3})` : ""}.`
        : "Wszystkie punkty checklisty są ukończone i potwierdzone!";

      project.notebook = buildDefaultNotebookForProject(project, project.notebook);
      project.updatedAt = nowIso;
    }

    persist();
    return { ok: true, newlyConfirmedCount };
  }

  function getSummary({ queueTasks = [] } = {}) {
    if (Array.isArray(queueTasks) && queueTasks.length > 0) {
      reconcileWithQueueAndRepo({ queueTasks });
    }
    let totalChecklistItems = 0;
    let completedChecklistItems = 0;
    let partialChecklistItems = 0;
    let verifiedWorkingProjects = 0;
    let pctSum = 0;

    for (const p of state.projects) {
      if (p.workingStatus === "WORKS_VERIFIED") verifiedWorkingProjects += 1;
      pctSum += Number(p.overallProgressPct || 0);
      for (const it of p.checklist || []) {
        totalChecklistItems += 1;
        if (it.status === "VERIFIED_DONE") completedChecklistItems += 1;
        else if (it.status === "IN_PROGRESS_PARTIAL") partialChecklistItems += 1;
      }
    }

    return {
      totalProjects: state.projects.length,
      verifiedWorkingProjects,
      totalChecklistItems,
      completedChecklistItems,
      partialChecklistItems,
      overallPct: state.projects.length > 0 ? Math.round(pctSum / state.projects.length) : 0,
    };
  }

  function getProjectsSnapshot({ queueStatus = null, allTasks = null } = {}) {
    const queueTasks = Array.isArray(allTasks) && allTasks.length > 0
      ? allTasks
      : [
          ...(queueStatus?.recentTasks || []),
          ...(queueStatus?.upcomingTasks || []),
          ...(queueStatus?.currentTask ? [queueStatus.currentTask] : []),
        ];
    if (queueTasks.length > 0 || state.projects.some((p) => !p.whatIsDonePl || !p.notebook || !p.statusBadgeTier)) {
      reconcileWithQueueAndRepo({ queueTasks });
    }
    return {
      ok: true,
      digestPath: DIGEST_REL_PATH.replace(/\\/g, "/"),
      lastControlledReviewAt: state.lastControlledReviewAt,
      updatedAt: state.updatedAt,
      summary: getSummary({ queueTasks: [] }),
      projects: state.projects.map((p) => ({
        ...p,
        notebook: p.notebook ? { ...p.notebook } : buildDefaultNotebookForProject(p),
        checklist: (p.checklist || []).map((it) => ({
          ...it,
          notebook: it.notebook ? { ...it.notebook } : buildDefaultNotebookForItem(it, p),
        })),
        confirmedNotes: (p.confirmedNotes || []).slice(0, 15),
      })),
    };
  }

  function createProject({
    title,
    descriptionPl,
    checklistItemsInput = [],
    targetFiles = [],
    verifyTestFile = "",
    autoEnqueue = true,
    enqueueTaskFn = null,
    queueStatus = null,
  }) {
    const cleanTitle = String(title || "").trim().slice(0, 120);
    const cleanDesc = String(descriptionPl || "").trim().slice(0, 2000);
    if (!cleanTitle || !cleanDesc) {
      return { ok: false, error: "Podaj nazwę projektu oraz opis co ma być zrobione." };
    }
    const projId = `proj_custom_${Date.now()}_${crypto.randomBytes(2).toString("hex")}`;
    const rawItems = extractChecklistLines(cleanDesc, checklistItemsInput);
    const normTargets = (Array.isArray(targetFiles) ? targetFiles : [])
      .map((f) => String(f || "").replace(/\\/g, "/").trim())
      .filter(Boolean)
      .slice(0, 5);
    const normVerify = String(verifyTestFile || "").replace(/\\/g, "/").trim();

    const checklist = [];
    for (let i = 0; i < rawItems.length; i += 1) {
      const entry = rawItems[i];
      const itemTitle = String(entry.titlePl || "").trim().slice(0, 160);
      const itemKind = ["module", "wish", "prompt", "test_contract"].includes(entry.kind) ? entry.kind : "wish";
      const linkedTaskIds = [];
      if (autoEnqueue !== false && typeof enqueueTaskFn === "function") {
        const enq = enqueueTaskFn({
          title: `[Projekt: ${cleanTitle.slice(0, 32)}] ${itemTitle.slice(0, 72)}`,
          prompt:
            `[ZADANIE Z ZAKŁADKI PROJEKTY — 0,00 PLN]\n` +
            `Projekt: ${cleanTitle}\n` +
            `Cel projektu: ${cleanDesc}\n` +
            `Punkt checklisty: ${itemTitle}\n` +
            (normTargets.length ? `Pliki docelowe: ${normTargets.join(", ")}\n` : "") +
            (normVerify ? `Test weryfikacyjny: ${normVerify}\n` : "") +
            `WYMAGANIE: wprowadź realną, harmonijną zmianę pasującą do architektury JARVIS (ES2019, Zero-Blur, brak wycieków sekretów).`,
          category: "project_wish",
          targetFiles: normTargets,
          verifyTestFile: normVerify,
          priorityFront: true,
        });
        if (enq?.ok && enq.task?.id) linkedTaskIds.push(enq.task.id);
      }
      checklist.push({
        id: `${projId}_it_${i + 1}`,
        kind: itemKind,
        titlePl: itemTitle,
        prompt: String(entry.prompt || itemTitle).slice(0, 800),
        targetFiles: normTargets,
        verifyTestFile: normVerify,
        categoryId: null,
        linkedTaskIds,
        probe: normTargets.length ? { files: normTargets, requiredPatterns: [] } : null,
        status: "PENDING",
        progressPct: 0,
        evidencePl: linkedTaskIds.length ? `W kolejce 24/7 (${linkedTaskIds.join(", ")})` : "Oczekuje",
        manualConfirmedDone: false,
        verifiedAt: null,
      });
    }

    const now = new Date().toISOString();
    const project = {
      id: projId,
      title: cleanTitle,
      descriptionPl: cleanDesc,
      custom: true,
      verifyTestFile: normVerify,
      createdAt: now,
      updatedAt: now,
      lastVerifiedAt: null,
      lastTestProbeOk: null,
      lastTestProbeAt: null,
      lastTestProbeSummaryPl: "",
      checklist,
      confirmedNotes: [],
      whatIsDonePl: "Jeszcze brak ukończonych punktów.",
      doesItWorkPl: "W BUDOWIE — czeka na realizację pierwszych zadań.",
      whatIsLeftPl: `Do zrobienia (${checklist.length}): ${checklist.map((c) => c.titlePl).slice(0, 3).join("; ")}.`,
      workingStatus: "IN_BUILD",
      overallProgressPct: 0,
    };
    appendConfirmedNote(project, {
      milestoneKey: `created:${projId}`,
      authorPl: "Rejestr Projektów Forge",
      statusBadge: "UTWORZONO",
      notePl: `Dodano projekt „${cleanTitle}” z ${checklist.length} punktami checklisty${autoEnqueue !== false ? " i wysłano zadania do kolejki 24/7" : ""}.`,
      evidencePl: `punkty: ${checklist.length}`,
    });

    state.projects.unshift(project);
    const snap = getProjectsSnapshot({ queueStatus });
    return { ok: true, project: snap.projects.find((p) => p.id === projId) || project, snapshot: snap };
  }

  function addChecklistItem({
    projectId,
    titlePl,
    kind = "wish",
    prompt = "",
    targetFiles = [],
    verifyTestFile = "",
    autoEnqueue = true,
    enqueueTaskFn = null,
    queueStatus = null,
  }) {
    const project = state.projects.find((p) => p.id === String(projectId || ""));
    if (!project) return { ok: false, error: "Nie znaleziono wskazanego projektu." };
    const cleanTitle = String(titlePl || "").trim().slice(0, 160);
    if (!cleanTitle) return { ok: false, error: "Podaj treść punktu checklisty / życzenia." };
    const cleanKind = ["module", "wish", "prompt", "test_contract"].includes(kind) ? kind : "wish";
    const normTargets = (Array.isArray(targetFiles) ? targetFiles : [])
      .map((f) => String(f || "").replace(/\\/g, "/").trim())
      .filter(Boolean)
      .slice(0, 5);
    const normVerify = String(verifyTestFile || project.verifyTestFile || "").replace(/\\/g, "/").trim();
    const linkedTaskIds = [];
    if (autoEnqueue !== false && typeof enqueueTaskFn === "function") {
      const enq = enqueueTaskFn({
        title: `[${project.title.slice(0, 28)}] ${cleanTitle.slice(0, 72)}`,
        prompt:
          `[NOWE ŻYCZENIE W PROJEKCIE — 0,00 PLN]\n` +
          `Projekt: ${project.title}\n` +
          `Punkt checklisty: ${cleanTitle}\n` +
          (prompt ? `Szczegóły: ${String(prompt).trim().slice(0, 1200)}\n` : "") +
          (normTargets.length ? `Pliki docelowe: ${normTargets.join(", ")}\n` : "") +
          (normVerify ? `Test weryfikacyjny: ${normVerify}\n` : "") +
          `WYMAGANIE: wprowadź minimalną, harmonijną zmianę (ES2019, Zero-Blur, brak wycieków sekretów).`,
        category: "project_wish",
        targetFiles: normTargets,
        verifyTestFile: normVerify,
        priorityFront: true,
      });
      if (enq?.ok && enq.task?.id) linkedTaskIds.push(enq.task.id);
    }

    const item = {
      id: `${project.id}_it_${Date.now()}_${crypto.randomBytes(1).toString("hex")}`,
      kind: cleanKind,
      titlePl: cleanTitle,
      prompt: String(prompt || cleanTitle).slice(0, 1200),
      targetFiles: normTargets,
      verifyTestFile: normVerify,
      categoryId: null,
      linkedTaskIds,
      probe: normTargets.length ? { files: normTargets, requiredPatterns: [] } : null,
      status: "PENDING",
      progressPct: 0,
      evidencePl: linkedTaskIds.length ? `W kolejce 24/7 (${linkedTaskIds.join(", ")})` : "Dodane przez właściciela",
      manualConfirmedDone: false,
      verifiedAt: null,
    };
    project.checklist.push(item);
    appendConfirmedNote(project, {
      milestoneKey: `added:${item.id}`,
      authorPl: "Rejestr Projektów Forge",
      statusBadge: "NOWE ŻYCZENIE",
      notePl: `Dopisano do checklisty: „${cleanTitle}”${linkedTaskIds.length ? " (wysłane do kolejki 24/7)" : ""}.`,
      evidencePl: linkedTaskIds.join(", "),
    });

    const snap = getProjectsSnapshot({ queueStatus });
    return { ok: true, item, snapshot: snap };
  }

  /**
   * Samodzielna weryfikacja przez Agenta Kontrolującego (Nadzorca / Critic, 0,00 PLN):
   * - rekoncyliuje sondy kodu i zadania z kolejki 24/7,
   * - opcjonalnie uruchamia realną sondę Vitest (`--maxWorkers=1`) na `verifyTestFile`,
   * - zapisuje sygnowaną notatkę odbiorczą (z syntezą `Nemotron-3 Ultra 550B` lub uczciwym fallbackiem deterministycznym).
   */
  async function runControllingAgentVerification({
    projectId = null,
    providerPool = null,
    queueStatus = null,
    allTasks = null,
    runVitestProbe = true,
  } = {}) {
    const queueTasks = Array.isArray(allTasks) && allTasks.length > 0
      ? allTasks
      : [
          ...(queueStatus?.recentTasks || []),
          ...(queueStatus?.upcomingTasks || []),
          ...(queueStatus?.currentTask ? [queueStatus.currentTask] : []),
        ];
    reconcileWithQueueAndRepo({ queueTasks });

    const targets = projectId
      ? state.projects.filter((p) => p.id === String(projectId))
      : state.projects;
    if (targets.length === 0) {
      return { ok: false, error: "Nie znaleziono wskazanego projektu do weryfikacji." };
    }

    const nowIso = new Date().toISOString();
    const verifiedSummaries = [];

    for (const project of targets) {
      let probeSummary = "";
      if (runVitestProbe && project.verifyTestFile && !process.env.VITEST) {
        const res = await runVitestProbeAsync(root, project.verifyTestFile);
        project.lastTestProbeOk = res.ok;
        project.lastTestProbeAt = nowIso;
        project.lastTestProbeSummaryPl = res.summaryPl;
        probeSummary = res.summaryPl;
      }

      let authorPl = "Agent Kontrolujący (Sonda)";
      let notePl = `Potwierdzono stan projektu (${project.overallProgressPct}%): ${project.doesItWorkPl} ${project.whatIsLeftPl}`;
      if (providerPool && typeof providerPool.invokeForRole === "function" && targets.length <= 2) {
        try {
          const itemLines = (project.checklist || [])
            .map((it) => `- [${it.status} ${it.progressPct}%] ${it.titlePl} (${it.evidencePl || "brak"})`)
            .join("\n");
          const prevNotes = (project.confirmedNotes || []).slice(0, 3).map((n) => n.notePl).join(" | ");
          const userNoteLine = project.notebook?.userNotesPl ? `\nNotatka właściciela (trzymaj się jej!): ${project.notebook.userNotesPl}` : "";
          const reply = await providerPool.invokeForRole("architect", {
            system:
              "Jesteś Agentem Kontrolującym jakość projektów w JARVIS Forge. " +
              "Potwierdź krótko (1–2 zdania po polsku), co jest realnie zrobione i potwierdzone, czy działa " +
              "oraz co należy zrobić w następnym kroku. Zwróć WYŁĄCZNIE JSON: {\"notePl\":\"...\"}.",
            messages: [{
              role: "user",
              content:
                `Projekt: ${project.title} (${project.overallProgressPct}%)\n` +
                `Sonda testów: ${probeSummary || "nie uruchamiano"}\n` +
                `Checklista:\n${itemLines}\n` +
                `Wcześniej potwierdzone: ${prevNotes || "brak"}${userNoteLine}`,
            }],
            tools: [],
            costPolicy: "zero_cost",
            memoryOverride: memory,
          });
          const parsed = safeExtractJson(reply?.content || "");
          if (parsed && parsed.notePl) {
            notePl = String(parsed.notePl).trim().slice(0, 340);
            authorPl = `Agent Kontrolujący (${[reply?.provider, reply?.model].filter(Boolean).join("/") || "Nadzorca"})`;
          }
        } catch { /* fallback deterministyczny */ }
      }

      project.lastVerifiedAt = nowIso;
      const badge = project.lastTestProbeOk === false
        ? "BŁĄD TESTU"
        : project.lastTestProbeOk === true
          ? "POTWIERDZONO TESTEM"
          : `ODBIÓR ${project.overallProgressPct}%`;
      appendConfirmedNote(project, {
        milestoneKey: `verify:${project.id}:${nowIso.slice(0, 16)}:${project.overallProgressPct}:${project.lastTestProbeOk}`,
        authorPl,
        statusBadge: badge,
        notePl,
        evidencePl: probeSummary || project.whatIsDonePl.slice(0, 140),
      });
      project.notebook = buildDefaultNotebookForProject(project, project.notebook);
      project.notebook.supervisorNotesPl = String(redactDeep(`[${badge}] ${notePl}`).value || "").slice(0, 800);
      project.notebook.updatedAt = nowIso;

      if (memory && typeof memory.recordFactLink === "function") {
        memory.recordFactLink({
          subject: project.id,
          relation: "stan_projektu_potwierdzony",
          object: `${project.overallProgressPct}% (${project.workingStatus})`,
          files: project.verifyTestFile ? [project.verifyTestFile] : [],
          confidence: project.lastTestProbeOk === true ? 0.98 : 0.85,
        });
      }

      verifiedSummaries.push({ projectId: project.id, title: project.title, overallProgressPct: project.overallProgressPct, probeSummary });
    }

    reconcileWithQueueAndRepo({ queueTasks });
    state.lastControlledReviewAt = nowIso;
    persist();

    return {
      ok: true,
      verifiedCount: targets.length,
      verifiedSummaries,
      snapshot: getProjectsSnapshot({ queueStatus, allTasks }),
    };
  }

  function updateNotebook({
    projectId,
    itemId = null,
    whatPl,
    whereFiles,
    whereSymbols,
    howItWorksPl,
    doNotRebuildPl,
    userNotesPl,
    supervisorNotesPl,
    updatedBy = "user",
  } = {}) {
    const project = state.projects.find((p) => p.id === String(projectId || ""));
    if (!project) return { ok: false, error: "Nie znaleziono wskazanego projektu." };
    const cleanItemId = itemId ? String(itemId).trim() : "";
    const nowIso = new Date().toISOString();
    const author = ["user", "supervisor", "system"].includes(updatedBy) ? updatedBy : "user";

    let targetObj = project;
    let baseNotebook = project.notebook ? { ...project.notebook } : buildDefaultNotebookForProject(project);
    if (cleanItemId) {
      const foundItem = (project.checklist || []).find((it) => it.id === cleanItemId);
      if (!foundItem) return { ok: false, error: "Nie znaleziono wskazanego punktu checklisty." };
      targetObj = foundItem;
      baseNotebook = foundItem.notebook ? { ...foundItem.notebook } : buildDefaultNotebookForItem(foundItem, project);
    }

    const redactText = (val, maxLen) => String(redactDeep(String(val ?? "")).value || "").trim().slice(0, maxLen);
    if (whatPl !== undefined) baseNotebook.whatPl = redactText(whatPl, 600);
    if (whereFiles !== undefined) baseNotebook.whereFiles = normalizeStringList(whereFiles, 16, 160);
    if (whereSymbols !== undefined) baseNotebook.whereSymbols = normalizeStringList(whereSymbols, 16, 120);
    if (howItWorksPl !== undefined) baseNotebook.howItWorksPl = redactText(howItWorksPl, 800);
    if (doNotRebuildPl !== undefined) baseNotebook.doNotRebuildPl = redactText(doNotRebuildPl, 600);
    if (userNotesPl !== undefined) baseNotebook.userNotesPl = redactText(userNotesPl, 1200);
    if (supervisorNotesPl !== undefined) baseNotebook.supervisorNotesPl = redactText(supervisorNotesPl, 800);
    baseNotebook.updatedAt = nowIso;
    baseNotebook.updatedBy = author;

    targetObj.notebook = baseNotebook;
    project.updatedAt = nowIso;
    persist();

    return {
      ok: true,
      projectId: project.id,
      itemId: cleanItemId || null,
      notebook: { ...baseNotebook },
      snapshot: getProjectsSnapshot({}),
    };
  }

  function getAlreadyBuiltRegistry() {
    if (state.projects.some((p) => !p.notebook || !p.statusBadgeTier)) {
      reconcileWithQueueAndRepo({ queueTasks: [] });
    }
    const items = [];
    for (const p of state.projects) {
      for (const it of p.checklist || []) {
        if (it.status === "VERIFIED_DONE" || it.alreadyBuiltGuard) {
          const nb = it.notebook || buildDefaultNotebookForItem(it, p);
          items.push({
            projectId: p.id,
            projectTitle: p.title,
            itemId: it.id,
            titlePl: it.titlePl,
            status: it.status,
            progressPct: Number(it.progressPct || 0),
            statusBadgeTier: it.statusBadgeTier || "BUILT_IN_CODE_GREEN",
            statusBadgeLabelPl: it.statusBadgeLabelPl || "🟩 W KODZIE",
            whereFiles: Array.isArray(nb.whereFiles) ? nb.whereFiles : [],
            whereSymbols: Array.isArray(nb.whereSymbols) ? nb.whereSymbols : [],
            howItWorksPl: nb.howItWorksPl || "",
            doNotRebuildPl: nb.doNotRebuildPl || "",
            userNotesPl: nb.userNotesPl || "",
            lastCommitSha: nb.lastCommitSha || null,
          });
        }
      }
    }
    return items;
  }

  function buildSupervisorKnowledgeBrief({ targetFiles = [], maxChars = 2400 } = {}) {
    if (state.projects.some((p) => !p.notebook || !p.statusBadgeTier)) {
      reconcileWithQueueAndRepo({ queueTasks: [] });
    }
    const normTargets = new Set(normalizeStringList(targetFiles, 12, 160));
    const lines = [
      "[WSPÓLNY NOTATNIK PROJEKTÓW — CO · GDZIE · JAK · ZAKAZ BUDOWANIA 2×]",
      "ZASADA: Zanim utworzysz plik lub funkcję, sprawdź poniższy rejestr. NIE buduj drugi raz elementów oznaczonych jako ZBUDOWANE!",
    ];

    // Najpierw projekty powiązane z plikami docelowymi, potem pozostałe
    const ordered = [...state.projects].sort((a, b) => {
      const aHit = (a.notebook?.whereFiles || []).some((f) => normTargets.has(f)) ? 1 : 0;
      const bHit = (b.notebook?.whereFiles || []).some((f) => normTargets.has(f)) ? 1 : 0;
      return bHit - aHit;
    });

    for (const p of ordered) {
      const nb = p.notebook || buildDefaultNotebookForProject(p);
      lines.push(`\n• PROJEKT: ${p.title} (${p.overallProgressPct || 0}% · ${p.statusBadgeLabelPl || p.workingStatus})`);
      if (nb.whereFiles?.length) lines.push(`  Gdzie: ${nb.whereFiles.slice(0, 5).join(", ")}`);
      if (nb.whereSymbols?.length) lines.push(`  Symbole: ${nb.whereSymbols.slice(0, 5).join(", ")}`);
      if (nb.doNotRebuildPl) lines.push(`  Nie buduj 2×: ${nb.doNotRebuildPl.slice(0, 220)}`);
      if (nb.userNotesPl) lines.push(`  Notatka użytkownika: ${nb.userNotesPl.slice(0, 260)}`);
      for (const it of p.checklist || []) {
        if (it.notebook?.userNotesPl) {
          lines.push(`  - [${it.titlePl}] Notatka: ${it.notebook.userNotesPl.slice(0, 180)}`);
        }
      }
      if (lines.join("\n").length >= maxChars) break;
    }

    const joined = lines.join("\n");
    return joined.length > maxChars ? `${joined.slice(0, maxChars - 3)}…` : joined;
  }

  function checkDuplicateWork({ title = "", prompt = "", targetFiles = [], isBugFix = false } = {}) {
    const combinedText = `${String(title || "")} ${String(prompt || "")}`;
    const looksLikeFixOrTest = isBugFix || /\b(?:napraw|popraw|błąd|blad|bug|fix|regres|test|asercj|usunię|usun|czyść|wyczysc|uprość|duplikat|zaktualizuj|rozszerz)\b/i.test(foldPlText(combinedText));
    const looksLikeRebuildFromScratch = /\b(?:od zera|od nowa|nowy modul|stworz nowy|utworz nowy|zaimplementuj od|zbuduj nowy|drugi system|ponownie zbuduj)\b/i.test(foldPlText(combinedText));
    if (looksLikeFixOrTest && !looksLikeRebuildFromScratch) {
      return { isDuplicate: false, reasonPl: "", matchedProjectId: null, matchedItemId: null, matchedTitlePl: "", whereFiles: [], whereSymbols: [] };
    }

    const queryKw = extractKeywordsForDupCheck(title);
    const normTargets = new Set(normalizeStringList(targetFiles, 10, 160));
    const registry = getAlreadyBuiltRegistry();

    for (const entry of registry) {
      if (entry.status !== "VERIFIED_DONE") continue;
      const entryKw = extractKeywordsForDupCheck(entry.titlePl);
      let kwMatches = 0;
      for (const k of queryKw) {
        if (entryKw.has(k)) kwMatches += 1;
      }
      const symMatches = (entry.whereSymbols || []).filter((s) => s.length >= 6 && combinedText.includes(s));
      const fileOverlap = (entry.whereFiles || []).filter((f) => normTargets.has(f));

      const strongKeywordMatch = kwMatches >= 3 || (kwMatches >= 2 && queryKw.size > 0 && kwMatches / queryKw.size >= 0.65);
      const symbolRebuildMatch = symMatches.length >= 1 && (looksLikeRebuildFromScratch || fileOverlap.length >= 1);

      if (strongKeywordMatch || (symbolRebuildMatch && kwMatches >= 1)) {
        return {
          isDuplicate: true,
          reasonPl: `Moduł „${entry.titlePl}” jest już ZBUDOWANY 100% (${entry.whereFiles.slice(0, 3).join(", ") || "repozytorium"}${entry.whereSymbols.length ? ` · symbole: ${entry.whereSymbols.slice(0, 3).join(", ")}` : ""}). NIE buduj go drugi raz!`,
          matchedProjectId: entry.projectId,
          matchedItemId: entry.itemId,
          matchedTitlePl: entry.titlePl,
          whereFiles: entry.whereFiles,
          whereSymbols: entry.whereSymbols,
        };
      }
    }

    return { isDuplicate: false, reasonPl: "", matchedProjectId: null, matchedItemId: null, matchedTitlePl: "", whereFiles: [], whereSymbols: [] };
  }

  // Pierwsza rekoncyliacja, jeśli brakuje opisów, notatników lub statusów zielonych
  if (state.projects.some((p) => !p.whatIsDonePl || !p.notebook || !p.statusBadgeTier)) {
    reconcileWithQueueAndRepo({ queueTasks: [] });
  }

  const api = {
    reconcileWithQueueAndRepo,
    getSummary,
    getProjectsSnapshot,
    createProject,
    addChecklistItem,
    updateNotebook,
    getAlreadyBuiltRegistry,
    buildSupervisorKnowledgeBrief,
    checkDuplicateWork,
    runControllingAgentVerification,
  };
  PROJECTS_LEDGER_INSTANCES.set(cacheKey, api);
  return api;
}
