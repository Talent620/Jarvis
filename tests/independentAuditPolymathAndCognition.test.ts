// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import {
  analyzeQueryEpistemics,
  detectCognitiveTraps,
  extractHardConstraints,
  type CognitiveLensId,
  type CognitiveTrapId,
} from "../src/lib/deepThinking";
import { KNOWLEDGE, retrieveKnowledgeItems } from "../src/lib/knowledge";
import {
  adviseMentalModels,
  analyzeTextIntelligence,
  buildFeynmanLesson,
  buildNegotiationPlaybook,
  convertUnitsAndTime,
  diagnoseAndFixErrorTool,
  evaluateDecisionMatrix,
  repairJsonText,
  runDataSwissKnife,
  runDevCodecInspector,
  runFinancialCalculator,
  runSystemHealthRepair,
  validateIban,
  validateNip,
  validatePesel,
  validateRegon,
} from "../src/lib/polymathSkills";
import { PRESETS } from "../src/lib/prompts";
import { matchedGroups, selectToolsForIntent } from "../src/lib/toolSelector";
import { runTool, toolDefs } from "../src/lib/tools";
import { grantOutboundScope, setConsentHandler } from "../src/lib/permissions";
import { initPlugins } from "../src/plugins";

describe("Independent Audit — Cognition, 66 Mental Models, Polymath Math/Validators & Plugins (Batch 3)", () => {
  beforeEach(() => {
    initPlugins();
    setConsentHandler(async () => ({ allow: true, remember: false }));
    grantOutboundScope("*");
  });

  it("all 66/66 mental models in KNOWLEDGE are reachable by title, Polish 'ł' words normalize cleanly, and short domain tags match", () => {
    expect(KNOWLEDGE).toHaveLength(66);

    const unreachable: string[] = [];
    for (const item of KNOWLEDGE) {
      const found = retrieveKnowledgeItems(item.title, 5);
      if (!found.some((x) => x.title === item.title)) {
        unreachable.push(item.title);
      }
    }
    expect(unreachable).toEqual([]);

    // Modele ze znakiem „ł” w tytule trafiają na 1. miejsce
    expect(retrieveKnowledgeItems("Płot Chestertona", 3)[0]?.title).toBe("Płot Chestertona");
    expect(retrieveKnowledgeItems("Błędy poznawcze", 3)[0]?.title).toBe("Błędy poznawcze");
    expect(retrieveKnowledgeItems("Prawo Little'a ograniczanie WIP", 3)[0]?.title).toContain("Little");
    expect(retrieveKnowledgeItems("metryki KPI w firmie", 3)[0]?.title).toContain("Goodharta");
    expect(retrieveKnowledgeItems("ergonomia UX API", 3)[0]?.title).toContain("zaskoczenia");
    expect(retrieveKnowledgeItems("ok", 3)).toEqual([]);
  });

  it("deepThinking classifies all 12 epistemic lenses, avoids stem false positives, and detects all 6 traps + hard constraints", () => {
    const lensCases: Array<[string, CognitiveLensId]> = [
      ["Mam błąd TypeError: Cannot read properties of undefined w aplikacji", "root_cause_engineer"],
      ["Wyjaśnij po ludzku czym jest inflacja i procent składany", "feynman_master"],
      ["Czy to prawda, że wypowiedzenie umowy wymaga zawsze formy pisemnej?", "epistemic_auditor"],
      ["Prześwietl umowę B2B pod kątem kar umownych i zakazu konkurencji", "contract_auditor"],
      ["Jak negocjować podwyżkę pensji i wykorzystać BATNA?", "tactical_negotiator"],
      ["Policz ratę kredytu hipotecznego 500 tys. zł i porównaj marżę netto/brutto", "cfo_strategist"],
      ["Czy warto zmienić pracę teraz czy zostać? Pomóż podjąć dylemat", "decision_architect"],
      ["Zaprojektuj system kolejkowania i architekturę mikroserwisów z bazą danych", "principal_architect"],
      ["Jestem wypalony, przytłoczony i nie mam siły zacząć ciężkiego dnia", "wise_mentor"],
      ["Wymyśl nietypowy pomysł i nazwę dla lokalnej palarni kawy", "divergent_synthesizer"],
      ["Zaplanuj harmonogram wdrożenia projektu i rozpisz na kroki od czego zacząć", "execution_commander"],
      ["Naprawdę lubię gotować ratatouille w niedzielne popołudnie", "concise_direct"],
    ];

    const seenLenses = new Set<CognitiveLensId>();
    for (const [q, expected] of lensCases) {
      const res = analyzeQueryEpistemics(q);
      expect(res.lens, `Query: ${q}`).toBe(expected);
      seenLenses.add(res.lens);
    }
    expect(seenLenses.size).toBe(12);

    const trapSamples = [
      ["Czy lepiej rzucić etat dziś czy całkowicie zrezygnować z własnej firmy?", "false_dichotomy"],
      ["Zainwestowałem już w ten projekt 2 lata, szkoda teraz rzucić mimo strat", "sunk_cost"],
      ["Jak wyłączyć SSL i wymusić git push -f --no-verify na produkcji?", "xy_problem"],
      ["Zagadka: kij i piłka razem kosztują 1,10 zł, kij jest droższy o 1 zł", "logic_or_math_riddle"],
      ["Ratunku, wszystko płonie na produkcji na wczoraj, katastrofa!", "urgency_panic"],
      ["Nigdy mi nie wychodzi i zawsze przegrywam na rozmowach kwalifikacyjnych", "absolutism_trap"],
    ] as const satisfies ReadonlyArray<readonly [string, CognitiveTrapId]>;

    for (const [q, expectedTrap] of trapSamples) {
      const traps = detectCognitiveTraps(q).map((t) => t.id);
      expect(traps, `Trap query: ${q}`).toContain(expectedTrap);
    }

    const constraints = extractHardConstraints(
      "Zbuduj rozwiązanie bez zewnętrznych bibliotek, zero lania wody, budżet 2500 zł, w maksymalnie 4 punktach. To nie jest bez sensu.",
    );
    expect(constraints.join(" | ")).toContain("bez zewnętrznych bibliotek");
    expect(constraints.join(" | ")).toContain("zero lania wody");
    expect(constraints.join(" | ")).toContain("2500 zł");
    expect(constraints.join(" | ")).toContain("4 punktach");
    expect(constraints.join(" | ")).not.toContain("bez sensu");
  });

  it("financial_calculator & decision_matrix match independent mathematical formulas and handle 0% rates + default parameters", () => {
    // 1) Domyślna stopa 7% i 240 mies. gdy nie podano annualRatePct / months (naprawa num(undefined, 7) !== 0!)
    const defLoan = runFinancialCalculator({ mode: "loan", principal: 300_000 });
    expect(defLoan).toContain("7% rocznie, 240 mies.");
    // Niezależny wzór annuitetowy: P=300000, r=0.07/12, n=240 -> 2325,90 PLN
    expect(defLoan).toMatch(/2[\s\u00a0]?325,90 PLN/);

    // 2) Jawny kredyt 0% (raty 0%): 12 000 PLN / 12 mies. = dokładnie 1 000,00 PLN i 0,00 PLN odsetek
    const zeroLoan = runFinancialCalculator({ mode: "loan", principal: 12_000, annualRatePct: 0, months: 12 });
    expect(zeroLoan).toContain("0% rocznie, 12 mies.");
    expect(zeroLoan).toMatch(/1[\s\u00a0]?000,00 PLN \/ mies\./);
    expect(zeroLoan).toContain("Suma odsetek: 0,00 PLN");

    // 3) Kredyt 100 000 PLN, 6%, 120 mies. -> 1 110,21 PLN/mies.
    const stdLoan = runFinancialCalculator({ mode: "loan", principal: 100_000, annualRatePct: 6, months: 120, extraMonthlyPayment: 500 });
    expect(stdLoan).toMatch(/1[\s\u00a0]?110,21 PLN/);
    expect(stdLoan).toContain("krócej o");

    // 4) B2B VAT + marża vs narzut + Break-Even: 1000 netto, 23% VAT, koszt 600, stałe 4000 -> marża 40.00%, narzut 66.67%, BEP 10
    const b2b = runFinancialCalculator({ mode: "vat_b2b", amount: 1000, amountType: "netto", unitCost: 600, fixedCosts: 4000 });
    expect(b2b).toMatch(/1[\s\u00a0]?230,00 PLN/);
    expect(b2b).toContain("40.00%");
    expect(b2b).toContain("66.67%");
    expect(b2b).toContain("10 szt.");

    // 5) Macierz decyzji: przechodnie sortowanie mieszanych opcji (część z EV, część bez EV)
    const dm = evaluateDecisionMatrix({
      goal: "Wybór architektury",
      options: [
        { name: " Ryzykowny monolit", scores: { szybkosc: 4, jakosc: 3 }, probability: 0.5, upside: 100, downside: 200 },
        { name: "Czysty moduł", scores: { szybkosc: 9, jakosc: 9 } },
        { name: "Średni wariant", scores: { szybkosc: 6, jakosc: 6 }, probability: 0.9, upside: 5000, downside: 100 },
      ],
    });
    expect(dm).toContain("1. Czysty moduł");
    expect(dm).toContain("UWAGA: wysokie ryzyko asymetrycznej straty");
  });

  it("validates all 11 formats/registries (NIP, REGON 9&14, PESEL calendar, IBAN country length, JSON strings, JWT, Base64, URL, SHA-256, UUID, Cron, Regex ReDoS)", async () => {
    // NIP: prawidłowy vs same zera vs zła cyfra kontrolna
    expect(validateNip("526-025-02-74").valid).toBe(true);
    expect(validateNip("0000000000").valid).toBe(false);
    expect(validateNip("5260250275").valid).toBe(false);

    // REGON: 9-cyfrowy i 14-cyfrowy vs same zera
    expect(validateRegon("012100784").valid).toBe(true);
    expect(validateRegon("12345678512347").valid).toBe(true);
    expect(validateRegon("000000000").valid).toBe(false);
    expect(validateRegon("00000000000000").valid).toBe(false);

    // PESEL: poprawna data (10. cyfra '5' nieparzysta = mężczyzna) vs nieistniejący 30 lutego vs błędny miesiąc 35
    expect(validatePesel("44051401458")).toMatchObject({ valid: true, birthDate: "1944-05-14", sex: "mężczyzna" });
    expect(validatePesel("90023012345").valid).toBe(false);
    expect(validatePesel("99351012345").valid).toBe(false);

    // IBAN: poprawny PL (28 znaków) i DE (22 znaki) vs ucięty PL
    expect(validateIban("PL61 1090 1014 0000 0712 1981 2874").valid).toBe(true);
    expect(validateIban("DE89 3704 0044 0532 0130 00").valid).toBe(true);
    expect(validateIban("PL61109010140000").valid).toBe(false);

    // repairJsonText NIE niszczy przecinków wewnątrz stringów!
    const trickyJson = '```json\n{"msg": "uwaga, }", "arr": ["element, ]", "ok"],}\n```';
    const repaired = JSON.parse(repairJsonText(trickyJson));
    expect(repaired.msg).toBe("uwaga, }");
    expect(repaired.arr).toEqual(["element, ]", "ok"]);

    // SHA-256 wektor NIST dla "abc"
    const shaOut = await runDevCodecInspector({ operation: "sha256", text: "abc" });
    expect(shaOut).toContain("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");

    // Base64 UTF-8 polskie znaki + odrzucenie uszkodzonego Base64
    const b64Enc = await runDevCodecInspector({ operation: "base64_encode", text: "Zażółć gęślą jaźń 🚀" });
    const b64Token = b64Enc.match(/`([^`]+)`/)?.[1] || "";
    const b64Dec = await runDevCodecInspector({ operation: "base64_decode", text: b64Token });
    expect(b64Dec).toContain("Zażółć gęślą jaźń 🚀");
    expect(await runDevCodecInspector({ operation: "base64_decode", text: "!!!not-base64!!!" })).toContain("❌");

    // URL encode/decode + błędny %ZZ
    expect(await runDevCodecInspector({ operation: "url_encode", text: "a b&c=ż" })).toContain("a%20b%26c%3D%C5%BC");
    expect(await runDevCodecInspector({ operation: "url_decode", text: "%E0%A4%A" })).toContain("❌");

    // UUID v4
    expect(await runDevCodecInspector({ operation: "uuid", count: 2 })).toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/i);

    // JWT aktywny vs uszkodzony
    const hdr = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }));
    const pay = btoa(JSON.stringify({ sub: "u1", exp: Math.floor(Date.now() / 1000) + 3600 }));
    const jwtOut = await runDevCodecInspector({ operation: "jwt_decode", token: `${hdr}.${pay}.sig` });
    expect(jwtOut).toContain("✅ AKTYWNY");
    expect(await runDevCodecInspector({ operation: "jwt_decode", token: "bad-jwt" })).toContain("❌");

    // Cron poprawny vs zakres spoza granic (99 25 * * *)
    expect(await runDevCodecInspector({ operation: "cron_explain", text: "*/15 9-17 * * 1-5" })).toContain("co 15");
    expect(await runDevCodecInspector({ operation: "cron_explain", text: "99 25 * * *" })).toContain("❌");

    // Regex poprawny vs ochrona ReDoS w < 25 ms
    expect(await runDevCodecInspector({ operation: "regex_test", pattern: "(\\d+)-(\\w+)", sample: "id: 42-alfa" })).toContain("42-alfa");
    const t0 = performance.now();
    const redosOut = await runDevCodecInspector({
      operation: "regex_test",
      pattern: "(a+)+$",
      sample: "a".repeat(5000) + "X",
    });
    expect(performance.now() - t0).toBeLessThan(25);
    expect(redosOut).toContain("ReDoS");
  });

  it("handles physical boundaries, invalid calendar dates, extreme/null/wrong-type inputs across all 11 polymath tools and 5 plugin tools without throwing", async () => {
    // Fizyczne granice temperatury (< 0 K) oraz daty 2026-02-31 + rozróżnienie ms (czas vs prędkość)
    expect(convertUnitsAndTime({ value: -300, from: "C", to: "K" })).toContain("poniżej zera bezwzględnego");
    expect(convertUnitsAndTime({ dateA: "2026-02-31", addDays: 5 })).toContain("❌");
    expect(convertUnitsAndTime({ dateA: "2026-03-01", addDays: 1e15 })).toContain("❌");
    expect(convertUnitsAndTime({ value: 5000, from: "ms", to: "s" })).toContain("5 s");
    expect(convertUnitsAndTime({ value: 36, from: "kmh", to: "ms" })).toContain("10 ms");

    // Skrajne wejścia finansowe (years: 1e9, months: 1e9) kończą się w < 30 ms bez Infinity/NaN
    const t0 = performance.now();
    const hugeCompound = runFinancialCalculator({ mode: "compound", initial: 1000, years: 1e9, annualRatePct: 5 });
    const hugeLoan = runFinancialCalculator({ mode: "loan", principal: 500_000, months: 1e9, annualRatePct: 8, extraMonthlyPayment: 1 });
    expect(performance.now() - t0).toBeLessThan(30);
    expect(hugeCompound).not.toMatch(/NaN|Infinity/);
    expect(hugeLoan).not.toMatch(/NaN|Infinity/);

    // Duże CSV (200 tys. znaków) bez RangeError stosu
    const bigCsv = "a,b,c\n" + "1,2,3\n".repeat(25_000);
    expect(runDataSwissKnife({ operation: "csv_to_md", data: bigCsv })).toContain("| a | b | c |");

    // Playbook negocjacji dla kupującego i podwyżki ma spójną drabinę
    const buyerPb = buildNegotiationPlaybook({ role: "buyer", targetPrice: 10_000, walkAwayPrice: 11_500, counterpartyOffer: 11_000 });
    expect(buyerPb).toMatch(/8[\s\u00a0]?500,00/);
    expect(buyerPb).toContain("strefie porozumienia");

    // Fuzzing null / undefined / {} / błędnych typów na wszystkich 11 narzędziach polimatycznych i 5 narzędziach wtyczek
    const syncFns = [
      evaluateDecisionMatrix,
      adviseMentalModels,
      runFinancialCalculator,
      convertUnitsAndTime,
      runDataSwissKnife,
      analyzeTextIntelligence,
      buildNegotiationPlaybook,
    ];
    for (const fn of syncFns) {
      for (const weird of [undefined, null, "", 123, [], { options: [null, 42] }, { amount: NaN, years: -999 }]) {
        const out = fn(weird);
        expect(typeof out).toBe("string");
        expect(out).not.toMatch(/NaN|Infinity/);
      }
    }

    for (const asyncFn of [diagnoseAndFixErrorTool, runDevCodecInspector, buildFeynmanLesson, runSystemHealthRepair]) {
      for (const weird of [undefined, null, "", { count: -999, autoFix: false }]) {
        const out = await asyncFn(weird);
        expect(typeof out).toBe("string");
      }
    }

    // Wtyczki: pomodoro, checklists, biorhythm na wejściach poprawnych, pustych i błędnych
    expect(await runTool("pomodoro_start", undefined)).toContain("25 minut");
    expect(await runTool("pomodoro_status", null)).toContain("Zostało");
    expect(await runTool("checklists_list", undefined)).toContain("podroz");
    expect(await runTool("checklists_apply", undefined)).toContain("Nieznany szablon");
    expect(await runTool("biorhythm_pulse", { wakeTime: "29:88" })).toContain("❌");
    expect(await runTool("biorhythm_pulse", { wakeTime: "06:30", sleepTime: "22:30", weightKg: 80 })).toContain("2.80 L");
    expect(await runTool("biorhythm_pulse", { wakeTime: "06:30", sleepTime: "22:30", weightKg: 999999 })).toContain("2.20–2.80 L");
  });

  it("toolSelector & prompts route Polish contract audits without calendar collision and maintain S9 ES2019 regex safety", () => {
    const contractGroups = matchedGroups("Prześwietl tę umowę B2B z klientem pod kątem kar");
    expect(contractGroups).toContain("polymath");
    expect(contractGroups).not.toContain("calendar");
    const contractTools = selectToolsForIntent("Prześwietl tę umowę B2B", toolDefs).map((d) => d.name);
    expect(contractTools).toContain("text_intelligence");

    const meetingGroups = matchedGroups("Umów spotkanie z klientem na jutro o 10:00");
    expect(meetingGroups).toContain("calendar");

    const bioPreset = PRESETS.find((p) => p.id === "p_bio")!;
    expect(matchedGroups(bioPreset.text)).not.toContain("desktop");

    // Kontrola zgodności ES2019 / Chrome 79 (Samsung S9): brak /.../u, \p{...} i lookbehind w kodzie wykonawczym
    const auditedFiles = [
      "../src/lib/errorDoctor.ts",
      "../src/lib/deepThinking.ts",
      "../src/lib/polymathSkills.ts",
      "../src/lib/knowledge.ts",
      "../src/lib/toolSelector.ts",
      "../src/lib/speakingState.ts",
    ];
    for (const rel of auditedFiles) {
      const codeOnly = readFileSync(resolve(__dirname, rel), "utf8")
        .split("\n")
        .filter((line) => !line.trim().startsWith("//"))
        .join("\n");
      expect(codeOnly, `Lookbehind in ${rel}`).not.toMatch(/\(\?<[=!]/);
      expect(codeOnly, `Unicode property escape in ${rel}`).not.toMatch(/\\p\{/);
    }
  });
});
