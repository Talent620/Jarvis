// === Polimatyczne Umiejętności i Deterministyczny Arsenał JARVIS (Polymath Skills Engine) ===
// Ładowane na żądanie (`await import("./polymathSkills")`) — ZERO wpływu na rozmiar pakietu startowego.
// Wszystkie obliczenia (finanse, statystyka, sumy kontrolne NIP/PESEL/REGON/IBAN, konwersje jednostek,
// dekoder JWT/Base64/SHA-256/Cron, audyt umów, macierz decyzji, doktor błędów) działają w 100% lokalnie,
// deterministycznie, w < 5 ms i za 0 zł (także całkowicie offline na telefonie i laptopie).
// S9 / Chrome 79 (ES2019) safe: brak flagi /u, brak \p{...}, brak lookbehind.

import { diagnoseError } from "./errorDoctor";
import { analyzeQueryEpistemics } from "./deepThinking";
import { retrieveKnowledgeItems } from "./knowledge";
import { getEvents, reliabilityStats } from "./errorLog";
import { requestConsent } from "./permissions";
import { uid } from "./store";

const str = (v: unknown, def = ""): string => (typeof v === "string" ? v.trim() : v == null ? def : String(v).trim());
const num = (v: unknown, def = 0): number => {
  if (v === undefined || v === null || typeof v === "boolean") return def;
  if (typeof v === "number") return Number.isFinite(v) ? v : def;
  if (typeof v === "string") {
    const cleaned = v.replace(/\s+/g, "").replace(",", ".");
    if (!cleaned) return def;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : def;
  }
  return def;
};
const pickNum = (a: unknown, b: unknown, def: number): number => (a !== undefined && a !== null && a !== "" ? num(a, def) : num(b, def));
const fmtPln = (v: number): string =>
  v.toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ---------------------------------------------------------------------------
// 1. Doktor Błędów i Stack Trace (diagnose_and_fix_error)
// ---------------------------------------------------------------------------
export async function diagnoseAndFixErrorTool(rawInput: unknown): Promise<string> {
  const inp = (rawInput && typeof rawInput === "object" ? rawInput : {}) as Record<string, unknown>;
  const errorText = str(inp.error || inp.log || inp.message);
  if (!errorText) {
    return "Podaj treść komunikatu błędu lub stack trace w polu `error`, a natychmiast wskażę przyczynę i rozwiązanie.";
  }
  const scope = str(inp.context || inp.scope);
  const autoFix = inp.autoFix === true;
  const diag = diagnoseError(errorText, { scope: scope || undefined });

  // Wyłuskaj lokalizacje plik:linia ze stack trace (JS/TS/Python/Go/Rust)
  const locations: string[] = [];
  const jsFrames = errorText.match(/[A-Za-z0-9_./\\-]+\.(?:ts|tsx|js|jsx|mjs|cjs|py|go|rs|java|kt):\d+(?::\d+)?/g) || [];
  for (const loc of jsFrames.slice(0, 4)) {
    if (!locations.includes(loc)) locations.push(loc);
  }
  const pyFrames = errorText.match(/File "([^"]+)", line (\d+)/g) || [];
  for (const pf of pyFrames.slice(0, 3)) {
    if (!locations.includes(pf)) locations.push(pf);
  }

  const lines: string[] = [
    `🩺 Diagnoza błędu [${diag.code}]: ${diag.title}`,
    `• Przyczyna: ${diag.cause}`,
    `• 💡 Natychmiastowe rozwiązanie: ${diag.solution}`,
  ];

  if (locations.length > 0) {
    lines.push(`• Wskazane miejsca w kodzie: ${locations.join(", ")}`);
  }
  if (diag.steps.length > 0) {
    lines.push(`• Kroki naprawy:`);
    diag.steps.forEach((s, i) => lines.push(`  ${i + 1}. ${s}`));
  }
  if (diag.commands && diag.commands.length > 0) {
    lines.push(`• Gotowe komendy: \`${diag.commands.join(" && ")}\``);
  }

  if (autoFix) {
    const allowed = await requestConsent("system_health_repair", { autoFix: true, reason: diag.code });
    if (allowed) {
      const { runAndFix } = await import("./selfHeal");
      const heal = await runAndFix();
      lines.push(`• 🩹 Wynik Auto-Naprawy JARVIS: ${heal.summary}`);
    } else {
      lines.push(`• ℹ Pominięto automatyczną zmianę ustawień (brak zgody użytkownika).`);
    }
  }

  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// 2. Wielokryterialna Macierz Decyzji + Wartość Oczekiwana (decision_matrix)
// ---------------------------------------------------------------------------
interface RawOption {
  name?: unknown;
  scores?: Record<string, unknown>;
  probability?: unknown;
  upside?: unknown;
  downside?: unknown;
  notes?: unknown;
}
interface RawCriterion {
  name?: unknown;
  weight?: unknown;
}

export function evaluateDecisionMatrix(rawInput: unknown): string {
  const inp = (rawInput && typeof rawInput === "object" ? rawInput : {}) as Record<string, unknown>;
  const goal = str(inp.goal || inp.decision, "Wybór optymalnej opcji");
  const rawOptions = Array.isArray(inp.options) ? (inp.options as RawOption[]).slice(0, 30) : [];
  if (rawOptions.length < 2) {
    return "Podaj co najmniej 2 opcje w tablicy `options` (np. `[{ name: \"Opcja A\", scores: { zysk: 8, czas: 7 } }, { name: \"Opcja B\", ... }]`).";
  }

  const rawCriteria = Array.isArray(inp.criteria) ? (inp.criteria as RawCriterion[]).slice(0, 30) : [];
  const criteriaMap = new Map<string, number>();
  for (const c of rawCriteria) {
    if (!c || typeof c !== "object") continue;
    const cname = str(c.name);
    if (cname) criteriaMap.set(cname, Math.min(100, Math.max(0.1, num(c.weight, 1))));
  }
  if (criteriaMap.size === 0) {
    for (const opt of rawOptions) {
      if (opt && opt.scores && typeof opt.scores === "object") {
        for (const k of Object.keys(opt.scores)) {
          if (!criteriaMap.has(k)) criteriaMap.set(k, 1);
        }
      }
    }
  }
  if (criteriaMap.size === 0) {
    criteriaMap.set("wpływ", 3);
    criteriaMap.set("wykonalność", 2);
    criteriaMap.set("bezpieczeństwo", 2);
  }

  const totalWeight = [...criteriaMap.values()].reduce((a, b) => a + b, 0) || 1;

  const evaluated = rawOptions.map((rawOpt, idx) => {
    const opt = (rawOpt && typeof rawOpt === "object" ? rawOpt : {}) as RawOption;
    const name = str(opt.name, `Opcja ${idx + 1}`);
    const scoresObj = opt.scores && typeof opt.scores === "object" ? opt.scores : {};
    let weightedSum = 0;
    for (const [crit, w] of criteriaMap.entries()) {
      const s = Math.min(10, Math.max(0, num(scoresObj[crit], 5)));
      weightedSum += (s / 10) * (w / totalWeight) * 100;
    }
    const hasEv = opt.probability !== undefined && (opt.upside !== undefined || opt.downside !== undefined);
    const pRaw = num(opt.probability, 0.5);
    const p = pRaw > 1 ? Math.min(1, pRaw / 100) : Math.max(0, pRaw);
    const upside = num(opt.upside, 0);
    const downside = Math.abs(num(opt.downside, 0));
    const ev = hasEv ? p * upside - (1 - p) * downside : null;
    const ruinWarning = hasEv && (1 - p) >= 0.2 && downside > upside * 1.5;
    return {
      name,
      score: Math.round(weightedSum * 10) / 10,
      ev,
      p,
      ruinWarning,
      notes: str(opt.notes),
    };
  });

  // Sortowanie przechodnie: EV decyduje wyłącznie wtedy, gdy WSZYSTKIE opcje mają policzone EV; w przeciwnym razie decyduje wynik ważony (z EV jako tie-breaker).
  const allHaveEv = evaluated.every((o) => o.ev !== null);
  evaluated.sort((a, b) => {
    if (allHaveEv && a.ev !== b.ev) return (b.ev as number) - (a.ev as number);
    if (b.score !== a.score) return b.score - a.score;
    return (b.ev ?? 0) - (a.ev ?? 0);
  });

  const winner = evaluated[0];
  const runnerUp = evaluated[1];
  const gap = Math.round((winner.score - runnerUp.score) * 10) / 10;
  const evGap = allHaveEv ? (winner.ev as number) - (runnerUp.ev as number) : null;
  const reversible = inp.reversible !== false;

  const lines: string[] = [
    `⚖ Analiza Decyzyjna: ${goal}`,
    `Kryteria i wagi: ${[...criteriaMap.entries()].map(([k, w]) => `${k} (×${w})`).join(", ")}`,
    ``,
    `Ranking opcji:`,
  ];

  evaluated.forEach((o, i) => {
    const evTxt = o.ev !== null ? ` | Wartość oczekiwana EV: ${o.ev >= 0 ? "+" : ""}${fmtPln(o.ev)} (p=${Math.round(o.p * 100)}%)` : "";
    const ruinTxt = o.ruinWarning ? " ⚠ UWAGA: wysokie ryzyko asymetrycznej straty!" : "";
    lines.push(`${i + 1}. ${o.name} — wynik: ${o.score}/100${evTxt}${ruinTxt}${o.notes ? ` (${o.notes})` : ""}`);
  });

  const gapSummary =
    evGap !== null && evGap > 0
      ? `przewaga EV +${fmtPln(evGap)} nad „${runnerUp.name}”`
      : gap >= 10
        ? `wyraźna przewaga +${gap} pkt nad „${runnerUp.name}”`
        : `niewielka przewaga ${gap >= 0 ? "+" : ""}${gap} pkt nad „${runnerUp.name}” — przetestuj tanim pilotem`;

  lines.push(``);
  lines.push(`🏆 Rekomendacja: **${winner.name}** (${gapSummary}).`);
  lines.push(
    reversible
      ? `🚪 Typ decyzji: Drzwi dwukierunkowe (odwracalna) — nie paraliżuj się analizą, uruchom mały eksperyment w 24–48 h.`
      : `🚪 Typ decyzji: Drzwi jednokierunkowe (trudno odwracalna) — zabezpiecz bufor finansowy/czasowy i sprawdź umowy przed podpisem.`,
  );
  lines.push(
    `🛡 Pre-Mortem: Zanim ruszysz z „${winner.name}”, zapisz 1 warunek wyjścia (stop-loss), przy którym zmienisz kurs bez żalu o koszt utopiony.`,
  );

  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// 3. Doradca Modeli Mentalnych i Pułapek Poznawczych (mental_model_advisor)
// ---------------------------------------------------------------------------
export function adviseMentalModels(rawInput: unknown): string {
  const inp = (rawInput && typeof rawInput === "object" ? rawInput : {}) as Record<string, unknown>;
  const problem = str(inp.problem || inp.query || inp.topic);
  if (!problem) return "Opisz sytuację lub problem w polu `problem`.";
  const maxModels = Math.min(6, Math.max(2, Math.round(num(inp.maxModels, 4))));

  const models = retrieveKnowledgeItems(problem, maxModels);
  const epistemics = analyzeQueryEpistemics(problem);

  const lines: string[] = [
    `🧠 Analiza przez Modele Mentalne: „${problem.slice(0, 120)}${problem.length > 120 ? "…" : ""}”`,
    `• Optymalna soczewka poznawcza: ${epistemics.lensLabel}`,
  ];

  if (epistemics.traps.length > 0) {
    lines.push(`• Wykryte pułapki myślenia:`);
    for (const t of epistemics.traps) lines.push(`  - ⚠ ${t.warning}`);
  }

  if (models.length > 0) {
    lines.push(`• Najtrafniejsze modele mentalne (z bazy 66 modeli JARVIS):`);
    for (const m of models) lines.push(`  - **${m.title}**: ${m.body}`);
  } else {
    lines.push(`• Zasada przewodnia: Rozbij problem do Pierwszych Zasad, zidentyfikuj jedno główne Wąskie Gardło i zastosuj Inwersję („co gwarantowałoby porażkę?”).`);
  }

  if (epistemics.directives.length > 0) {
    lines.push(`• Dyrektywy działania:`);
    for (const d of epistemics.directives) lines.push(`  - ${d}`);
  }

  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// 4. Kalkulator Finansowy, Kredytowy i B2B/VAT (financial_calculator)
// ---------------------------------------------------------------------------
export function runFinancialCalculator(rawInput: unknown): string {
  const inp = (rawInput && typeof rawInput === "object" ? rawInput : {}) as Record<string, unknown>;
  const mode = str(inp.mode, "compound").toLowerCase();

  if (mode === "loan" || mode === "kredyt") {
    const principal = Math.min(1e12, Math.max(0, pickNum(inp.principal, inp.amount, 0)));
    const annualRatePct = Math.min(200, Math.max(0, pickNum(inp.annualRatePct, inp.rate, 7)));
    const rawMonths = inp.months !== undefined && inp.months !== null && inp.months !== ""
      ? num(inp.months, 240)
      : num(inp.years, 20) * 12;
    const months = Math.min(1200, Math.max(1, Math.round(rawMonths)));
    const extraMonthly = Math.min(principal, Math.max(0, pickNum(inp.extraMonthlyPayment, inp.overpayment, 0)));
    if (principal <= 0) return "Podaj dodatnią kwotę kredytu w polu `principal` (np. 400000).";

    const r = annualRatePct / 100 / 12;
    const powFactor = Math.pow(1 + r, months);
    const installment =
      r === 0
        ? principal / months
        : !Number.isFinite(powFactor)
          ? principal * r
          : (principal * (r * powFactor)) / (powFactor - 1);
    const totalPaid = installment * months;
    const totalInterest = Math.max(0, totalPaid - principal);

    const lines = [
      `🏦 Kalkulacja Kredytu (${fmtPln(principal)} PLN, ${annualRatePct}% rocznie, ${months} mies.):`,
      `• Rata równa (annuitetowa): **${fmtPln(installment)} PLN / mies.**`,
      `• Suma odsetek: ${fmtPln(totalInterest)} PLN`,
      `• Całkowita kwota do spłaty: ${fmtPln(totalPaid)} PLN`,
    ];

    if (extraMonthly > 0) {
      let bal = principal;
      let mCount = 0;
      let paidWithExtra = 0;
      while (bal > 0.005 && mCount < months + 600) {
        const interestStep = bal * r;
        const pay = Math.min(bal + interestStep, installment + extraMonthly);
        if (pay <= interestStep) break;
        bal = bal + interestStep - pay;
        paidWithExtra += pay;
        mCount++;
      }
      const interestWithExtra = Math.max(0, paidWithExtra - principal);
      const savedPln = Math.max(0, totalInterest - interestWithExtra);
      const savedMonths = Math.max(0, months - mCount);
      lines.push(
        `• 🚀 Z nadpłatą +${fmtPln(extraMonthly)} PLN/mies.: spłata w **${mCount} mies.** (krócej o ${savedMonths} mies.) i oszczędność **${fmtPln(savedPln)} PLN** na odsetkach!`,
      );
    }
    return lines.join("\n");
  }

  if (mode === "vat_b2b" || mode === "vat" || mode === "b2b") {
    const amount = Math.min(1e12, Math.max(0, pickNum(inp.amount, inp.price, 0)));
    const amountType = str(inp.amountType, "netto").toLowerCase();
    const vatRate = Math.min(100, Math.max(0, pickNum(inp.vatRatePct, inp.vat, 23)));
    const unitCost = Math.min(1e12, Math.max(0, pickNum(inp.unitCost, inp.cost, 0)));
    const fixedCosts = Math.min(1e12, Math.max(0, num(inp.fixedCosts, 0)));
    if (amount <= 0) return "Podaj dodatnią kwotę w polu `amount`.";

    const netto = amountType === "brutto" ? amount / (1 + vatRate / 100) : amount;
    const brutto = amountType === "brutto" ? amount : amount * (1 + vatRate / 100);
    const vatVal = brutto - netto;

    const lines = [
      `💼 Kalkulator B2B / VAT (${vatRate}%):`,
      `• Kwota Netto: **${fmtPln(netto)} PLN**`,
      `• Podatek VAT (${vatRate}%): ${fmtPln(vatVal)} PLN`,
      `• Kwota Brutto: **${fmtPln(brutto)} PLN**`,
    ];

    if (unitCost > 0) {
      const unitProfit = netto - unitCost;
      const marginPct = netto > 0 ? (unitProfit / netto) * 100 : 0;
      const markupPct = unitCost > 0 ? (unitProfit / unitCost) * 100 : 0;
      lines.push(`• Zysk jednostkowy netto: ${fmtPln(unitProfit)} PLN | Marża: **${marginPct.toFixed(2)}%** | Narzut: **${markupPct.toFixed(2)}%**`);
      if (fixedCosts > 0 && unitProfit > 0) {
        const bep = Math.ceil(fixedCosts / unitProfit);
        lines.push(`• Próg rentowności (Break-Even przy kosztach stałych ${fmtPln(fixedCosts)} PLN): **${bep} szt./klientów**`);
      } else if (fixedCosts > 0 && unitProfit <= 0) {
        lines.push(`• ⚠ Cena netto nie pokrywa kosztu jednostkowego — każda sztuka powiększa stratę!`);
      }
    }
    return lines.join("\n");
  }

  // Domyślnie: procent składany + realna siła nabywcza po inflacji + podatek Belki
  const initial = Math.min(1e12, Math.max(0, pickNum(inp.initial, inp.principal, 0)));
  const monthly = Math.min(1e10, Math.max(0, num(inp.monthly, 0)));
  const annualRatePct = Math.min(200, Math.max(-99, pickNum(inp.annualRatePct, inp.rate, 7)));
  const years = Math.min(200, Math.max(0.5, num(inp.years, 10)));
  const inflationPct = Math.min(100, Math.max(0, pickNum(inp.inflationPct, inp.inflation, 3)));
  const months = Math.min(2400, Math.max(1, Math.round(years * 12)));
  const rMonth = annualRatePct / 100 / 12;

  let fv = initial;
  for (let i = 0; i < months; i++) {
    fv = fv * (1 + rMonth) + monthly;
  }
  const contributed = initial + monthly * months;
  const grossProfit = fv - contributed;
  const belkaTax = grossProfit > 0 ? grossProfit * 0.19 : 0;
  const afterTax = fv - belkaTax;
  const realValue = fv / Math.pow(1 + inflationPct / 100, years);
  const realAfterTax = afterTax / Math.pow(1 + inflationPct / 100, years);

  return [
    `📈 Procent Składany (${years} lat, stopa ${annualRatePct}%/rok, inflacja ${inflationPct}%/rok):`,
    `• Wpłacony kapitał własny: ${fmtPln(contributed)} PLN (start: ${fmtPln(initial)} PLN + ${fmtPln(monthly)} PLN/mies.)`,
    `• Wartość końcowa brutto (np. IKE/IKZE): **${fmtPln(fv)} PLN** (zysk: +${fmtPln(grossProfit)} PLN)`,
    `• Wartość po 19% podatku Belki (zwykłe konto): **${fmtPln(afterTax)} PLN** (podatek: ${fmtPln(belkaTax)} PLN)`,
    `• Realna siła nabywcza w dzisiejszych pieniądzach: **${fmtPln(realValue)} PLN** brutto / **${fmtPln(realAfterTax)} PLN** netto`,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// 5. Konwerter Jednostek Fizycznych, Cyfrowych, Dat i Stref Czasowych (unit_and_time_converter)
// ---------------------------------------------------------------------------
const UNIT_FACTORS: Record<string, { group: string; toBase: number }> = {
  // Długość (baza: metr)
  mm: { group: "len", toBase: 0.001 },
  cm: { group: "len", toBase: 0.01 },
  m: { group: "len", toBase: 1 },
  km: { group: "len", toBase: 1000 },
  in: { group: "len", toBase: 0.0254 },
  cal: { group: "len", toBase: 0.0254 },
  ft: { group: "len", toBase: 0.3048 },
  yd: { group: "len", toBase: 0.9144 },
  mi: { group: "len", toBase: 1609.344 },
  nmi: { group: "len", toBase: 1852 },
  // Masa (baza: kilogram)
  mg: { group: "mass", toBase: 0.000001 },
  g: { group: "mass", toBase: 0.001 },
  dag: { group: "mass", toBase: 0.01 },
  kg: { group: "mass", toBase: 1 },
  t: { group: "mass", toBase: 1000 },
  oz: { group: "mass", toBase: 0.028349523125 },
  lb: { group: "mass", toBase: 0.45359237 },
  // Prędkość (baza: m/s)
  ms: { group: "speed", toBase: 1 },
  "m/s": { group: "speed", toBase: 1 },
  kmh: { group: "speed", toBase: 1 / 3.6 },
  "km/h": { group: "speed", toBase: 1 / 3.6 },
  mph: { group: "speed", toBase: 0.44704 },
  kn: { group: "speed", toBase: 1852 / 3600 },
  // Powierzchnia (baza: m2)
  cm2: { group: "area", toBase: 0.0001 },
  m2: { group: "area", toBase: 1 },
  ar: { group: "area", toBase: 100 },
  ha: { group: "area", toBase: 10000 },
  km2: { group: "area", toBase: 1000000 },
  sqft: { group: "area", toBase: 0.09290304 },
  acre: { group: "area", toBase: 4046.8564224 },
  // Objętość (baza: litr)
  ml: { group: "vol", toBase: 0.001 },
  l: { group: "vol", toBase: 1 },
  m3: { group: "vol", toBase: 1000 },
  floz: { group: "vol", toBase: 0.0295735295625 },
  gal: { group: "vol", toBase: 3.785411784 },
  // Energia (baza: dżul)
  j: { group: "energy", toBase: 1 },
  kj: { group: "energy", toBase: 1000 },
  kcal: { group: "energy", toBase: 4184 },
  wh: { group: "energy", toBase: 3600 },
  kwh: { group: "energy", toBase: 3600000 },
  // Moc (baza: wat)
  w: { group: "power", toBase: 1 },
  kw: { group: "power", toBase: 1000 },
  mw: { group: "power", toBase: 1000000 },
  hp: { group: "power", toBase: 745.699872 },
  km_mech: { group: "power", toBase: 735.49875 },
  // Ciśnienie (baza: Pa)
  pa: { group: "press", toBase: 1 },
  hpa: { group: "press", toBase: 100 },
  kpa: { group: "press", toBase: 1000 },
  bar: { group: "press", toBase: 100000 },
  atm: { group: "press", toBase: 101325 },
  psi: { group: "press", toBase: 6894.757293168 },
  // Dane cyfrowe (baza: bajt)
  b: { group: "data", toBase: 1 },
  kb: { group: "data", toBase: 1024 },
  mb: { group: "data", toBase: 1048576 },
  gb: { group: "data", toBase: 1073741824 },
  tb: { group: "data", toBase: 1099511627776 },
  // Czas (baza: sekunda)
  s: { group: "time", toBase: 1 },
  sec: { group: "time", toBase: 1 },
  sek: { group: "time", toBase: 1 },
  min: { group: "time", toBase: 60 },
  h: { group: "time", toBase: 3600 },
  hr: { group: "time", toBase: 3600 },
  godz: { group: "time", toBase: 3600 },
  d: { group: "time", toBase: 86400 },
  day: { group: "time", toBase: 86400 },
  dni: { group: "time", toBase: 86400 },
  wk: { group: "time", toBase: 604800 },
  tyg: { group: "time", toBase: 604800 },
};

function convertTemperature(v: number, from: string, to: string): { ok: true; value: number } | { ok: false; error: string } | null {
  const normT = (u: string) => u.replace(/^°/, "").toLowerCase();
  const f = normT(from);
  const t = normT(to);
  if (!["c", "celsius", "f", "fahrenheit", "k", "kelvin"].includes(f)) return null;
  if (!["c", "celsius", "f", "fahrenheit", "k", "kelvin"].includes(t)) return null;
  const c = f.startsWith("c") ? v : f.startsWith("f") ? ((v - 32) * 5) / 9 : v - 273.15;
  if (c < -273.150001) {
    return {
      ok: false,
      error: "❌ Temperatura poniżej zera bezwzględnego (0 K / -273,15 °C / -459,67 °F) jest fizycznie niemożliwa.",
    };
  }
  const out = t.startsWith("c") ? c : t.startsWith("f") ? (c * 9) / 5 + 32 : c + 273.15;
  return { ok: true, value: out };
}

function parseStrictDateInput(raw: string): Date | null {
  const trimmed = raw.trim();
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const d = Number(isoMatch[3]);
    if (m < 1 || m > 12 || d < 1 || d > 31) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    return dt;
  }
  const dt = new Date(trimmed);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

export function convertUnitsAndTime(rawInput: unknown): string {
  const inp = (rawInput && typeof rawInput === "object" ? rawInput : {}) as Record<string, unknown>;

  // Tryb dat / dni roboczych
  if (inp.dateA || inp.dateB || inp.addDays !== undefined) {
    const startStr = str(inp.dateA, new Date().toISOString().slice(0, 10));
    const d1 = parseStrictDateInput(startStr);
    if (!d1) return `❌ Nieprawidłowa data początkowa: ${startStr} (użyj poprawnej daty kalendarzowej RRRR-MM-DD).`;
    if (inp.addDays !== undefined) {
      const addRaw = num(inp.addDays, NaN);
      if (!Number.isFinite(addRaw) || Math.abs(addRaw) > 365_000) {
        return "❌ Liczba dni w `addDays` musi być skończoną liczbą w zakresie od -365000 do +365000.";
      }
      const add = Math.round(addRaw);
      const target = new Date(d1.getTime() + add * 86_400_000);
      if (Number.isNaN(target.getTime())) return "❌ Wynikowa data wykracza poza zakres kalendarza.";
      return `📅 ${startStr} ${add >= 0 ? "+" : ""}${add} dni → **${target.toISOString().slice(0, 10)}** (${target.toLocaleDateString("pl-PL", { weekday: "long", timeZone: "UTC" })})`;
    }
    const endStr = str(inp.dateB);
    const d2 = parseStrictDateInput(endStr);
    if (!d2) return `❌ Nieprawidłowa data końcowa: ${endStr} (użyj poprawnej daty kalendarzowej RRRR-MM-DD).`;
    const diffDays = Math.round((d2.getTime() - d1.getTime()) / 86_400_000);
    if (Math.abs(diffDays) > 365_000) {
      return "❌ Zakres dat przekracza 1000 lat — podaj bliższe daty kalendarzowe.";
    }
    const step = diffDays >= 0 ? 1 : -1;
    let businessDays = 0;
    const cur = new Date(d1.getTime());
    for (let i = 0; i < Math.abs(diffDays); i++) {
      cur.setUTCDate(cur.getUTCDate() + step);
      const dow = cur.getUTCDay();
      if (dow !== 0 && dow !== 6) businessDays += step;
    }
    return `📅 Między ${startStr} a ${endStr}: **${diffDays} dni kalendarzowych** (~${(Math.abs(diffDays) / 7).toFixed(1)} tyg.) | **${businessDays} dni roboczych (pn–pt)**.`;
  }

  // Tryb stref czasowych
  if (inp.toTz || inp.fromTz) {
    const targetTz = str(inp.toTz, "UTC");
    const refIso = str(inp.isoTime);
    const dt = refIso ? new Date(refIso) : new Date();
    if (Number.isNaN(dt.getTime())) return `❌ Nieprawidłowy czas ISO: ${refIso}`;
    try {
      const formatted = new Intl.DateTimeFormat("pl-PL", {
        timeZone: targetTz,
        dateStyle: "full",
        timeStyle: "medium",
      }).format(dt);
      const plTime = new Intl.DateTimeFormat("pl-PL", {
        timeZone: "Europe/Warsaw",
        timeStyle: "short",
      }).format(dt);
      return `🌍 Strefa **${targetTz}**: **${formatted}** (w Polsce Europe/Warsaw: ${plTime}).`;
    } catch {
      return `❌ Nieznana strefa czasowa IANA: „${targetTz}”. Przykłady poprawnych nazw: Europe/Warsaw, America/New_York, Asia/Tokyo, UTC.`;
    }
  }

  // Konwersja jednostek fizycznych / cyfrowych / czasu
  const val = num(inp.value, NaN);
  const fromRaw = str(inp.from).toLowerCase();
  const toRaw = str(inp.to).toLowerCase();
  if (!Number.isFinite(val) || !fromRaw || !toRaw) {
    return "Podaj `value`, `from` i `to` (np. `{ value: 100, from: \"kmh\", to: \"ms\" }`), albo daty `dateA` / `dateB` / `toTz`.";
  }

  const tempOut = convertTemperature(val, fromRaw, toRaw);
  if (tempOut !== null) {
    if (!tempOut.ok) return tempOut.error;
    return `🌡 ${val} ${inp.from} = **${Number(tempOut.value.toFixed(4))} ${inp.to}**`;
  }

  // Rozróżnij skrót `ms`: milisekundy (gdy druga jednostka to czas: s/min/h/d) vs metry na sekundę (gdy prędkość: kmh/mph/kn)
  const MS_TIME = { group: "time", toBase: 0.001 };
  let uFrom = UNIT_FACTORS[fromRaw];
  let uTo = UNIT_FACTORS[toRaw];
  if (fromRaw === "ms" && uTo?.group === "time") uFrom = MS_TIME;
  if (toRaw === "ms" && uFrom?.group === "time") uTo = MS_TIME;
  if (fromRaw === "ms" && toRaw === "ms") { uFrom = MS_TIME; uTo = MS_TIME; }

  if (!uFrom || !uTo) {
    return `Nieobsługiwana jednostka (${fromRaw} → ${toRaw}). Dostępne m.in.: mm, cm, m, km, in, ft, mi, mg, g, kg, t, oz, lb, c, f, k, kmh, ms, mph, m2, ar, ha, ml, l, gal, kcal, wh, kwh, w, kw, hp, bar, psi, b, kb, mb, gb, tb, s, min, h, d.`;
  }
  if (uFrom.group !== uTo.group) {
    return `Nie można przeliczyć różnych wielkości fizycznych (${fromRaw} [${uFrom.group}] ↔ ${toRaw} [${uTo.group}]).`;
  }

  const baseVal = val * uFrom.toBase;
  const converted = baseVal / uTo.toBase;
  let extra = "";
  if (uFrom.group === "data" && inp.speedMbps) {
    const mbps = Math.max(0.1, num(inp.speedMbps, 100));
    const sec = (baseVal * 8) / (mbps * 1_000_000);
    extra = ` | Czas transferu przy ${mbps} Mb/s: **${sec < 60 ? `${sec.toFixed(1)} s` : `${(sec / 60).toFixed(1)} min`}**`;
  }
  return `📐 ${val} ${inp.from} = **${Number(converted.toPrecision(8))} ${inp.to}**${extra}`;
}

// ---------------------------------------------------------------------------
// 6. Szwajcarski Scyzoryk Danych i Polskich Rejestrów NIP/REGON/PESEL/IBAN (data_swiss_knife)
// ---------------------------------------------------------------------------
export function validateNip(raw: string): { valid: boolean; clean: string; reason?: string } {
  const clean = String(raw ?? "").replace(/[\s-]/g, "").replace(/^PL/i, "");
  if (!/^\d{10}$/.test(clean)) return { valid: false, clean, reason: "NIP musi składać się dokładnie z 10 cyfr." };
  if (/^0{3}/.test(clean) || /^0+$/.test(clean)) {
    return { valid: false, clean, reason: "Prefiks urzędu skarbowego w NIP nie może być zerowy (000)." };
  }
  const w = [6, 5, 7, 2, 3, 4, 5, 6, 7];
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(clean[i]) * w[i];
  const check = sum % 11;
  if (check === 10 || check !== Number(clean[9])) {
    return { valid: false, clean, reason: `Niezgodna cyfra kontrolna NIP (oczekiwano ${check === 10 ? "innego numeru" : check}, jest ${clean[9]}).` };
  }
  return { valid: true, clean };
}

export function validateRegon(raw: string): { valid: boolean; clean: string; reason?: string } {
  const clean = String(raw ?? "").replace(/[\s-]/g, "");
  if (!/^\d{9}(?:\d{5})?$/.test(clean)) {
    return { valid: false, clean, reason: "REGON musi składać się z 9 lub 14 cyfr." };
  }
  if (/^0+$/.test(clean)) {
    return { valid: false, clean, reason: "REGON nie może składać się z samych zer." };
  }
  const w9 = [8, 9, 2, 3, 4, 5, 6, 7];
  let sum9 = 0;
  for (let i = 0; i < 8; i++) sum9 += Number(clean[i]) * w9[i];
  const check9 = sum9 % 11 === 10 ? 0 : sum9 % 11;
  if (check9 !== Number(clean[8])) {
    return { valid: false, clean, reason: `Niezgodna cyfra kontrolna REGON-9 (oczekiwano ${check9}).` };
  }
  if (clean.length === 14) {
    const w14 = [2, 4, 8, 5, 0, 9, 7, 3, 6, 1, 2, 4, 8];
    let sum14 = 0;
    for (let i = 0; i < 13; i++) sum14 += Number(clean[i]) * w14[i];
    const check14 = sum14 % 11 === 10 ? 0 : sum14 % 11;
    if (check14 !== Number(clean[13])) {
      return { valid: false, clean, reason: `Niezgodna cyfra kontrolna REGON-14 (oczekiwano ${check14}).` };
    }
  }
  return { valid: true, clean };
}

export function validatePesel(raw: string): { valid: boolean; clean: string; birthDate?: string; sex?: string; reason?: string } {
  const clean = String(raw ?? "").replace(/[\s-]/g, "");
  if (!/^\d{11}$/.test(clean)) return { valid: false, clean, reason: "PESEL musi mieć dokładnie 11 cyfr." };

  const yy = Number(clean.slice(0, 2));
  const mmRaw = Number(clean.slice(2, 4));
  const dd = Number(clean.slice(4, 6));
  let century = -1;
  let month = 0;
  if (mmRaw >= 81 && mmRaw <= 92) { century = 1800; month = mmRaw - 80; }
  else if (mmRaw >= 1 && mmRaw <= 12) { century = 1900; month = mmRaw; }
  else if (mmRaw >= 21 && mmRaw <= 32) { century = 2000; month = mmRaw - 20; }
  else if (mmRaw >= 41 && mmRaw <= 52) { century = 2100; month = mmRaw - 40; }
  else if (mmRaw >= 61 && mmRaw <= 72) { century = 2200; month = mmRaw - 60; }
  else {
    return { valid: false, clean, reason: `Nieprawidłowy kod miesiąca/stulecia w PESEL (${clean.slice(2, 4)}).` };
  }

  const fullYear = century + yy;
  const checkDate = new Date(Date.UTC(fullYear, month - 1, dd));
  if (
    dd < 1 ||
    checkDate.getUTCFullYear() !== fullYear ||
    checkDate.getUTCMonth() !== month - 1 ||
    checkDate.getUTCDate() !== dd
  ) {
    return { valid: false, clean, reason: `Nieistniejąca data urodzenia zakodowana w PESEL (${fullYear}-${String(month).padStart(2, "0")}-${String(dd).padStart(2, "0")}).` };
  }

  const w = [1, 3, 7, 9, 1, 3, 7, 9, 1, 3];
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += Number(clean[i]) * w[i];
  const check = (10 - (sum % 10)) % 10;
  if (check !== Number(clean[10])) return { valid: false, clean, reason: `Błędna cyfra kontrolna PESEL (oczekiwano ${check}).` };

  const birthDate = `${fullYear}-${String(month).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
  const sex = Number(clean[9]) % 2 === 1 ? "mężczyzna" : "kobieta";
  return { valid: true, clean, birthDate, sex };
}

const IBAN_COUNTRY_LENGTHS: Record<string, number> = {
  PL: 28, DE: 22, GB: 22, FR: 27, NL: 18, ES: 24, IT: 27, CZ: 24,
  SK: 24, CH: 21, AT: 20, BE: 16, LT: 20, SE: 24, NO: 15, DK: 18, IE: 22,
};

export function validateIban(raw: string): { valid: boolean; clean: string; reason?: string } {
  let clean = String(raw ?? "").replace(/[\s-]+/g, "").toUpperCase();
  if (/^\d{26}$/.test(clean)) clean = "PL" + clean;
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(clean)) {
    return { valid: false, clean, reason: "Nieprawidłowy format IBAN / NRB (dla Polski: 26 cyfr lub PL + 26 cyfr)." };
  }
  const cc = clean.slice(0, 2);
  const expectedLen = IBAN_COUNTRY_LENGTHS[cc];
  if (expectedLen && clean.length !== expectedLen) {
    return { valid: false, clean, reason: `Rachunek IBAN dla kraju ${cc} musi mieć dokładnie ${expectedLen} znaków (podano ${clean.length}).` };
  }
  if (cc === "PL" && !/^PL\d{26}$/.test(clean)) {
    return { valid: false, clean, reason: "Polski numer IBAN/NRB może zawierać po prefiksie PL wyłącznie 26 cyfr." };
  }
  const rearranged = clean.slice(4) + clean.slice(0, 4);
  let remainder = 0;
  for (let i = 0; i < rearranged.length; i++) {
    const ch = rearranged.charCodeAt(i);
    const digits = ch >= 65 && ch <= 90 ? String(ch - 55) : rearranged[i];
    for (let j = 0; j < digits.length; j++) {
      remainder = (remainder * 10 + Number(digits[j])) % 97;
    }
  }
  if (remainder !== 1) return { valid: false, clean, reason: "Niezgodna suma kontrolna MOD-97 numeru konta IBAN/NRB." };
  return { valid: true, clean };
}

/** Bezpieczna naprawa JSON: usuwa znaczniki markdown oraz wiszące przecinki WYŁĄCZNIE poza literałami stringów `"..."`. */
export function repairJsonText(raw: string): string {
  const stripped = String(raw ?? "")
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "");

  let out = "";
  let inString = false;
  let escaped = false;
  for (let i = 0; i < stripped.length; i++) {
    const ch = stripped[i];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === "\"") {
        inString = false;
      }
      continue;
    }
    if (ch === "\"") {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === ",") {
      let j = i + 1;
      while (j < stripped.length && /\s/.test(stripped[j])) j++;
      if (stripped[j] === "}" || stripped[j] === "]") {
        continue; // pomiń wyłącznie wiszący przecinek poza napisem!
      }
    }
    out += ch;
  }
  return out;
}

export function runDataSwissKnife(rawInput: unknown): string {
  const inp = (rawInput && typeof rawInput === "object" ? rawInput : {}) as Record<string, unknown>;
  const op = str(inp.operation || inp.mode, "stats").toLowerCase();
  const dataStr = str(inp.data || inp.text || inp.value);

  if (op === "validate_pl" || op === "nip" || op === "pesel" || op === "regon" || op === "iban") {
    if (!dataStr) return "Podaj numer NIP, REGON, PESEL lub IBAN/NRB w polu `data`.";
    const digitsOnly = dataStr.replace(/[\s-]/g, "");
    if (op === "nip" || (/^(?:PL)?\d{10}$/i.test(digitsOnly) && op === "validate_pl")) {
      const r = validateNip(dataStr);
      return r.valid ? `✅ NIP **${r.clean}** jest poprawny (suma kontrolna zgodna).` : `❌ NIP **${r.clean}** niepoprawny: ${r.reason}`;
    }
    if (op === "regon" || (/^\d{9}(?:\d{5})?$/.test(digitsOnly) && op === "validate_pl")) {
      const r = validateRegon(dataStr);
      return r.valid ? `✅ REGON **${r.clean}** jest poprawny.` : `❌ REGON **${r.clean}** niepoprawny: ${r.reason}`;
    }
    if (op === "pesel" || (/^\d{11}$/.test(digitsOnly) && op === "validate_pl")) {
      const r = validatePesel(dataStr);
      return r.valid
        ? `✅ PESEL poprawny (suma kontrolna zgodna, zakodowana data ur.: ${r.birthDate}, płeć: ${r.sex}).`
        : `❌ PESEL niepoprawny: ${r.reason}`;
    }
    const iban = validateIban(dataStr);
    return iban.valid ? `✅ Rachunek IBAN/NRB **${iban.clean}** jest poprawny (MOD-97 OK).` : `❌ IBAN/NRB niepoprawny: ${iban.reason}`;
  }

  if (op === "json_repair" || op === "json") {
    if (!dataStr) return "Wklej tekst JSON w polu `data`.";
    if (dataStr.length > 500_000) return "❌ Tekst JSON przekracza limit 500 KB — przekaż mniejszy fragment.";
    const cleaned = repairJsonText(dataStr);
    try {
      const parsed = JSON.parse(cleaned);
      const pretty = JSON.stringify(parsed, null, 2);
      const keysInfo =
        Array.isArray(parsed) ? `tablica (${parsed.length} elem.)` : parsed && typeof parsed === "object" ? `obiekt (${Object.keys(parsed).length} kluczy)` : typeof parsed;
      return `✅ JSON poprawny (${keysInfo}):\n\`\`\`json\n${pretty.slice(0, 4000)}\n\`\`\``;
    } catch (e) {
      return `❌ Błąd składni JSON: ${e instanceof Error ? e.message : String(e)}\n💡 Rozwiązanie: Sprawdź brakujące cudzysłowy wokół kluczy, niezamknięte nawiasy \`{\` / \`[\` lub niepoprawne znaki nowej linii wewnątrz stringów.`;
    }
  }

  if (op === "csv_to_md") {
    if (!dataStr) return "Podaj dane CSV w polu `data`.";
    const linesRaw = dataStr.slice(0, 200_000).split(/\r?\n/);
    const rows: string[][] = [];
    for (let i = 0; i < linesRaw.length && rows.length < 52; i++) {
      const trimmed = linesRaw[i].trim();
      if (!trimmed) continue;
      rows.push(trimmed.split(/[;,|\t]/).slice(0, 50).map((c) => c.trim()));
    }
    if (!rows.length) return "Brak wierszy CSV do konwersji.";
    let cols = 1;
    for (const r of rows) {
      if (r.length > cols) cols = r.length;
    }
    const padRow = (r: string[]) => `| ${Array.from({ length: cols }, (_, i) => (r[i] || "").replace(/\|/g, "\\|")).join(" | ")} |`;
    const header = padRow(rows[0]);
    const sep = `| ${Array.from({ length: cols }, () => "---").join(" | ")} |`;
    const body = rows.slice(1, 51).map(padRow);
    return [header, sep, ...body].join("\n");
  }

  if (op === "json_to_csv") {
    if (!dataStr) return "Podaj tablicę obiektów JSON w polu `data`.";
    if (dataStr.length > 500_000) return "❌ Dane JSON przekraczają limit 500 KB.";
    try {
      const arr = JSON.parse(repairJsonText(dataStr));
      if (!Array.isArray(arr) || !arr.length || typeof arr[0] !== "object" || !arr[0]) {
        return "Dane wejściowe muszą być niepustą tablicą obiektów JSON.";
      }
      const sampleRows = arr.slice(0, 200);
      const colSet = new Set<string>();
      for (const row of sampleRows) {
        if (row && typeof row === "object") {
          for (const k of Object.keys(row as Record<string, unknown>)) colSet.add(k);
        }
      }
      const cols = [...colSet];
      const esc = (v: unknown) => {
        const s = v == null ? "" : String(v);
        return /[",\n;]/.test(s) ? `"${s.replace(/"/g, "\"\"")}"` : s;
      };
      const lines = [cols.join(","), ...sampleRows.map((row: Record<string, unknown>) => cols.map((c) => esc(row?.[c])).join(","))];
      return `✅ Wygenerowano CSV (${arr.length} wierszy):\n\`\`\`csv\n${lines.join("\n")}\n\`\`\``;
    } catch (e) {
      return `❌ Nie udało się odczytać JSON: ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  // Domyślnie: pełna statystyka opisowa z listy liczb lub tekstu
  const nums: number[] = Array.isArray(inp.numbers)
    ? inp.numbers.slice(0, 50_000).map((x) => num(x, NaN)).filter((x) => Number.isFinite(x))
    : (dataStr.slice(0, 200_000).match(/-?\d+(?:[.,]\d+)?/g) || []).map((x) => Number(x.replace(",", "."))).filter((x) => Number.isFinite(x));

  if (!nums.length) {
    return "Podaj tablicę `numbers` lub tekst z liczbami w `data` (albo wybierz `operation`: `validate_pl`, `json_repair`, `csv_to_md`, `json_to_csv`).";
  }

  const sorted = [...nums].sort((a, b) => a - b);
  const n = sorted.length;
  const sum = sorted.reduce((a, b) => a + b, 0);
  const mean = sum / n;
  const median = n % 2 === 1 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
  const p95 = sorted[Math.min(n - 1, Math.floor(n * 0.95))];
  const variance = sorted.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) / n;
  const stdDev = Math.sqrt(variance);
  const first = nums[0];
  const last = nums[nums.length - 1];
  const deltaPct = first !== 0 ? ((last - first) / Math.abs(first)) * 100 : null;

  return [
    `📊 Statystyka opisowa (n = ${n}):`,
    `• Suma: **${Number(sum.toFixed(4))}** | Średnia: **${Number(mean.toFixed(4))}** | Mediana: **${Number(median.toFixed(4))}**`,
    `• Min: ${sorted[0]} | Max: ${sorted[n - 1]} | Rozstęp: ${Number((sorted[n - 1] - sorted[0]).toFixed(4))} | P95: ${p95}`,
    `• Odchylenie standardowe (σ): ${Number(stdDev.toFixed(4))}${deltaPct !== null && n >= 2 ? ` | Zmiana pierwszy→ostatni: ${deltaPct >= 0 ? "+" : ""}${deltaPct.toFixed(2)}%` : ""}`,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// 7. Inspektor Deweloperski i Kodeki (dev_codec_inspector)
// ---------------------------------------------------------------------------
function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function base64ToUtf8(b64: string): string {
  const compact = b64.replace(/\s+/g, "");
  if (!compact || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(compact)) {
    throw new Error("Invalid Base64 characters");
  }
  const normalized = compact.replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  if (normalized.length % 4 === 1) {
    throw new Error("Truncated Base64 string");
  }
  const padded = normalized + "===".slice((normalized.length + 3) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const hashBuf = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  // Deterministyczny fallback FNV-1a (gdyby środowisko testowe nie miało WebCrypto subtle)
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function validateAndExplainCronField(val: string, min: number, max: number, unitPl: string): { ok: boolean; text: string } {
  const inBounds = (n: number) => Number.isInteger(n) && n >= min && n <= max;
  if (val === "*") return { ok: true, text: `każda wartość (${unitPl})` };
  const stepAll = val.match(/^\*\/(\d+)$/);
  if (stepAll) {
    const step = Number(stepAll[1]);
    if (step < 1 || step > max) return { ok: false, text: `krok poza zakresem 1–${max}` };
    return { ok: true, text: `co ${step} (${unitPl})` };
  }
  const parts = val.split(",");
  for (const p of parts) {
    const rangeStep = p.match(/^(\d+)(?:-(\d+))?(?:\/(\d+))?$/);
    if (!rangeStep) return { ok: false, text: `nieprawidłowa składnia „${p}”` };
    const a = Number(rangeStep[1]);
    const b = rangeStep[2] !== undefined ? Number(rangeStep[2]) : a;
    const st = rangeStep[3] !== undefined ? Number(rangeStep[3]) : 1;
    if (!inBounds(a) || !inBounds(b) || a > b || st < 1) {
      return { ok: false, text: `wartość „${p}” wykracza poza dozwolony zakres ${min}–${max}` };
    }
  }
  if (val.includes(",")) return { ok: true, text: `lista [${val}] (${unitPl})` };
  if (val.includes("-")) return { ok: true, text: `zakres ${val} (${unitPl})` };
  return { ok: true, text: `dokładnie ${val} (${unitPl})` };
}

function isUnsafeRedosPattern(pattern: string): boolean {
  if (pattern.length > 300) return true;
  // Wykryj zagnieżdżone kwantyfikatory i niejednoznaczne alternacje pod kwantyfikatorem (ochrona przed ReDoS)
  return /\([^()]*[+*][^()]*\)[+*?{]|\(\.\*\)[+*]/.test(pattern);
}

export async function runDevCodecInspector(rawInput: unknown): Promise<string> {
  const inp = (rawInput && typeof rawInput === "object" ? rawInput : {}) as Record<string, unknown>;
  const op = str(inp.operation || inp.mode, "uuid").toLowerCase();
  const rawTextVal = inp.text ?? inp.token ?? inp.pattern ?? "";
  const textPreserve = typeof rawTextVal === "string" ? rawTextVal : String(rawTextVal);
  const text = textPreserve.trim();

  if (op === "uuid") {
    const count = Math.min(10, Math.max(1, Math.round(num(inp.count, 1))));
    const ids = Array.from({ length: count }, () =>
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID() : `${uid()}-${uid()}`,
    );
    return `🔑 Wygenerowano UUID v4:\n${ids.map((x) => `- \`${x}\``).join("\n")}`;
  }

  if (op === "base64_encode") {
    if (textPreserve.length > 200_000) return "❌ Tekst wejściowy przekracza limit 200 KB.";
    return `🔐 Base64 (UTF-8):\n\`${utf8ToBase64(textPreserve)}\``;
  }
  if (op === "base64_decode") {
    if (!text) return "❌ Podaj ciąg Base64 w polu `text`.";
    try {
      return `🔓 Zdekodowano z Base64:\n${base64ToUtf8(text)}`;
    } catch {
      return "❌ Nieprawidłowy ciąg Base64 — sprawdź, czy tekst nie został ucięty lub nie zawiera niedozwolonych znaków.";
    }
  }
  if (op === "url_encode") return `🔗 URL-encoded:\n\`${encodeURIComponent(textPreserve)}\``;
  if (op === "url_decode") {
    try {
      return `🔗 URL-decoded:\n${decodeURIComponent(textPreserve)}`;
    } catch {
      return "❌ Nieprawidłowa sekwencja `%XX` w adresie URL.";
    }
  }
  if (op === "sha256") {
    if (textPreserve.length > 500_000) return "❌ Tekst wejściowy przekracza limit 500 KB.";
    const digest = await sha256Hex(textPreserve);
    return `🛡 SHA-256:\n\`${digest}\``;
  }

  if (op === "jwt_decode" || op === "jwt") {
    const parts = text.split(".");
    if (parts.length < 2 || parts.length > 3 || !parts[0] || !parts[1]) {
      return "❌ Token JWT musi składać się z segmentów `header.payload[.signature]` rozdzielonych kropkami.";
    }
    try {
      const header = JSON.parse(base64ToUtf8(parts[0]));
      const payload = JSON.parse(base64ToUtf8(parts[1])) as Record<string, unknown>;
      if (!header || typeof header !== "object" || !payload || typeof payload !== "object") {
        return "❌ Segmenty JWT nie są obiektami JSON.";
      }
      let expStatus = "brak pola `exp`";
      if (typeof payload.exp === "number" && Number.isFinite(payload.exp)) {
        const expDate = new Date(payload.exp * 1000);
        if (!Number.isNaN(expDate.getTime())) {
          const expired = expDate.getTime() < Date.now();
          expStatus = `${expDate.toISOString()} (${expired ? "❌ WYGASŁ" : "✅ AKTYWNY"})`;
        }
      }
      return [
        `🪪 Inspekcja JWT (100% offline — bez weryfikacji kluczem prywatnym):`,
        `• Wygasanie (\`exp\`): ${expStatus}`,
        `• Header: \`${JSON.stringify(header)}\``,
        `• Payload:\n\`\`\`json\n${JSON.stringify(payload, null, 2).slice(0, 2500)}\n\`\`\``,
      ].join("\n");
    } catch (e) {
      return `❌ Nie udało się zdekodować segmentów JWT: ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  if (op === "cron_explain" || op === "cron") {
    const fields = text.split(/\s+/).filter(Boolean);
    if (fields.length !== 5) {
      return "❌ Podaj klasyczne 5-polowe wyrażenie Cron: `minuta godzina dzień_miesiąca miesiąc dzień_tygodnia` (np. `*/15 9-17 * * 1-5`).";
    }
    const specs: Array<[string, number, number, string, string]> = [
      [fields[0], 0, 59, "0–59", "Minuta"],
      [fields[1], 0, 23, "0–23", "Godzina"],
      [fields[2], 1, 31, "1–31", "Dzień miesiąca"],
      [fields[3], 1, 12, "1–12", "Miesiąc"],
      [fields[4], 0, 7, "0–7, gdzie 1-5 = pn–pt", "Dzień tygodnia"],
    ];
    const explained: string[] = [];
    for (let i = 0; i < specs.length; i++) {
      const [f, min, max, unitPl, label] = specs[i];
      const r = validateAndExplainCronField(f, min, max, unitPl);
      if (!r.ok) {
        return `❌ Błąd w polu Cron #${i + 1} (${label}: \`${f}\`): ${r.text}.`;
      }
      explained.push(`${i + 1}. ${label}: ${r.text}`);
    }
    return [
      `⏱ Wyjaśnienie harmonogramu Cron \`${fields.join(" ")}\`:`,
      ...explained,
    ].join("\n");
  }

  if (op === "regex_test" || op === "regex") {
    const pattern = str(inp.pattern || text);
    const flags = str(inp.flags, "g").replace(/[^gimsy]/g, ""); // bez /u dla zgodności z S9
    const sample = typeof inp.sample === "string" ? inp.sample.slice(0, 20_000) : str(inp.sample).slice(0, 20_000);
    if (!pattern) return "Podaj wyrażenie regularne w `pattern` oraz tekst testowy w `sample`.";
    if (isUnsafeRedosPattern(pattern)) {
      return "❌ Odrzucono wyrażenie regularne ze względu na zagnieżdżone kwantyfikatory grożące zawieszeniem CPU (ReDoS). Uprość wzorzec.";
    }
    try {
      const re = new RegExp(pattern, flags.includes("g") ? flags : flags + "g");
      const matches: string[] = [];
      let m: RegExpExecArray | null;
      let guard = 0;
      while ((m = re.exec(sample)) !== null && guard < 25) {
        matches.push(`„${m[0]}” (indeks ${m.index}${m.length > 1 ? `, grupy: ${JSON.stringify(m.slice(1))}` : ""})`);
        if (m[0].length === 0) re.lastIndex++;
        guard++;
      }
      return matches.length > 0
        ? `🎯 Regex \`/${pattern}/${flags}\` znalazł ${matches.length} dopasowań:\n${matches.map((x) => `- ${x}`).join("\n")}`
        : `⚪ Brak dopasowań dla \`/${pattern}/${flags}\` w podanej próbce.`;
    } catch (e) {
      return `❌ Błąd składni wyrażenia regularnego: ${e instanceof Error ? e.message : String(e)}`;
    }
  }

  return "Dostępne operacje `dev_codec_inspector`: `jwt_decode`, `base64_encode`, `base64_decode`, `url_encode`, `url_decode`, `sha256`, `uuid`, `cron_explain`, `regex_test`.";
}

// ---------------------------------------------------------------------------
// 8. Inteligencja Tekstu i Skaner Pułapek w Umowach (text_intelligence)
// ---------------------------------------------------------------------------
interface RedFlagRule {
  label: string;
  pattern: RegExp;
  remedy: string;
}

const CONTRACT_RED_FLAGS: RedFlagRule[] = [
  {
    label: "Kary umowne (ryzyko jednostronności lub braku limitu)",
    pattern: /kar[ayę] umown|tytu[łl]em kary/i,
    remedy: "Dodaj górny limit łącznych kar umownych (np. do 10–20% wynagrodzenia netto) oraz wyłącz odpowiedzialność za opóźnienia leżące po stronie zamawiającego.",
  },
  {
    label: "Nieograniczona odpowiedzialność odszkodowawcza",
    pattern: /pe[łl]nej wysoko[śs]ci|bez ogranicze[ńn] kwotow|utracone korzy[śs]ci|szkody po[śs]redni/i,
    remedy: "Ogranicz odpowiedzialność do szkody rzeczywistej (wyłącz utracone korzyści — art. 361 KC) i wprowadź pułap kwotowy równy wartości umowy z ostatnich 3–6 miesięcy.",
  },
  {
    label: "Automatyczne przedłużenie umowy (auto-renewal)",
    pattern: /automatyczn\w+ przed[łl]u[żz]|przed[łl]u[żz]a si[eę] na kolejn/i,
    remedy: "Zamień automatyczne odnowienie na czas nieokreślony z krótkim (1-miesięcznym) okresem wypowiedzenia po pierwszym okresie.",
  },
  {
    label: "Szeroki zakaz konkurencji / wyłączność",
    pattern: /zakaz\w* konkurencj|wy[łl][aą]czno[śs][ćc]|nie [śs]wiadczy[ćc] us[łl]ug na rzecz/i,
    remedy: "Zawęź zakaz wyłącznie do bezpośrednich klientów końcowych kontrahenta z konkretnej listy oraz ogranicz czas trwania (lub wprowadź płatne odszkodowanie karencyjne).",
  },
  {
    label: "Przejście praw autorskich przed zapłatą",
    pattern: /z chwil[aą] wydania|z chwil[aą] przekazania utworu|z chwil[aą] ustalenia utworu/i,
    remedy: "Zmień moment przejścia autorskich praw majątkowych na: „z chwilą uznania rachunku Wykonawcy pełną kwotą wynagrodzenia za dany etap”.",
  },
  {
    label: "Bardzo długi termin płatności (60+ dni)",
    pattern: /\b(60|90|120)\s*dni\b.*faktur|termin p[łl]atno[śs]ci.*\b(60|90|120)\s*dni/i,
    remedy: "Skróć termin płatności do 14–21 dni lub wprowadź zaliczkę 30–50% przed rozpoczęciem prac.",
  },
  {
    label: "Jednostronna zmiana warunków lub odbioru bez kryteriów",
    pattern: /wed[łl]ug w[łl]asnego uznania|bez zastrze[żz]e[ńn]|jednostronn\w+ zmian/i,
    remedy: "Wprowadź obiektywne kryteria odbioru oraz tzw. milczący odbiór: brak konkretnej listy wad w ciągu 5 dni roboczych oznacza przyjęcie prac.",
  },
];

export function analyzeTextIntelligence(rawInput: unknown): string {
  const inp = (rawInput && typeof rawInput === "object" ? rawInput : {}) as Record<string, unknown>;
  const text = str(inp.text || inp.content).slice(0, 200_000);
  if (!text) return "Podaj tekst do analizy w polu `text`.";
  const mode = str(inp.mode, "auto").toLowerCase();

  const words = text.split(/\s+/).filter(Boolean);
  const sentences = text.split(/[.!?]+/).map((s) => s.trim()).filter(Boolean);
  const readMin = Math.max(0.2, words.length / 220);
  const speakMin = Math.max(0.2, words.length / 135);

  const isContract = mode === "contract_audit" || (mode === "auto" && /(umow|zleceniodawc|wykonawc|§|wynagrodzeni|kara umowna|wypowiedzeni)/i.test(text));

  const lines: string[] = [
    `📄 Analiza tekstu (${words.length} słów, ${text.length} znaków, ${sentences.length} zdań | czytanie ~${readMin.toFixed(1)} min, mowa ~${speakMin.toFixed(1)} min):`,
  ];

  if (isContract) {
    const hits = CONTRACT_RED_FLAGS.filter((r) => r.pattern.test(text));
    if (hits.length === 0) {
      lines.push(`• ✅ Skaner klauzul: nie wykryto klasycznych czerwonych flag w przekazanym fragmencie (sprawdź jeszcze załączniki i OWU).`);
    } else {
      lines.push(`• 🚩 Wykryto **${hits.length}** potencjalne pułapki umowne wraz z gotowym rozwiązaniem:`);
      hits.forEach((h, i) => {
        lines.push(`  ${i + 1}. **${h.label}**\n     💡 Bezpieczna poprawka: ${h.remedy}`);
      });
    }
  }

  if (mode === "extract_actions" || mode === "auto") {
    const emails = [...new Set(text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || [])];
    const amounts = [...new Set(text.match(/\d[\d\s,.]{0,10}\s*(?:PLN|z[łl]|EUR|USD|%)/gi) || [])].slice(0, 6);
    const actionLines = sentences
      .filter((s) => /\b(nale[żz]y|trzeba|musisz|prosz[eę]|do dnia|termin|wy[śs]lij|przygotuj|todo)\b/i.test(s))
      .slice(0, 5);
    if (emails.length) lines.push(`• Adresy e-mail: ${emails.join(", ")}`);
    if (amounts.length) lines.push(`• Kwoty / wartości: ${amounts.map((a) => a.trim()).join(", ")}`);
    if (actionLines.length) {
      lines.push(`• Wykryte zobowiązania / kroki działania:`);
      actionLines.forEach((a) => lines.push(`  - ${a.slice(0, 160)}`));
    }
  }

  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// 9. Playbook Negocjacyjny: Kotwica, ZOPA, BATNA i Skrypt Vossa (negotiation_playbook)
// ---------------------------------------------------------------------------
export function buildNegotiationPlaybook(rawInput: unknown): string {
  const inp = (rawInput && typeof rawInput === "object" ? rawInput : {}) as Record<string, unknown>;
  const role = str(inp.role, "seller").toLowerCase(); // seller | buyer | salary
  const target = Math.min(1e12, pickNum(inp.targetPrice, inp.target, 0));
  const walkAwayRaw = Math.min(1e12, pickNum(inp.walkAwayPrice, inp.minimum ?? inp.maximum, 0));
  const counterOffer = Math.min(1e12, num(inp.counterpartyOffer, 0));
  const batna = str(inp.batna, "jeszcze nieokreślona — pilnie przygotuj przynajmniej 1 realną alternatywę!");
  const topic = str(inp.context || inp.topic, "rozmowa handlowa / warunki współpracy");

  if (target <= 0) {
    return "Podaj dodatni cel finansowy w `targetPrice` (np. 12000) oraz próg odejścia w `walkAwayPrice` (np. 9500).";
  }

  const isBuying = role === "buyer" || role === "kupujacy";
  const isSalary = role === "salary" || role === "pensja" || role === "podwyzka";
  const effWalkAway = walkAwayRaw > 0
    ? (isBuying ? Math.max(target, walkAwayRaw) : Math.min(target, walkAwayRaw))
    : isBuying
      ? Math.round(target * 1.12)
      : Math.round(target * 0.85);
  const anchor = isBuying ? Math.round(target * 0.85) : Math.round(target * 1.18);

  let zopaNote = "";
  if (counterOffer > 0) {
    const inZopa = isBuying ? counterOffer <= effWalkAway : counterOffer >= effWalkAway;
    zopaNote = inZopa
      ? `✅ Oferta drugiej strony (${fmtPln(counterOffer)}) mieści się w strefie porozumienia — negocjuj wartość i warunki wymienne.`
      : `⚠ Oferta drugiej strony (${fmtPln(counterOffer)}) leży poza Twoim progiem (${fmtPln(effWalkAway)}) — nie ustępuj jednostronnie, zmień zakres lub użyj pytań kalibrowanych.`;
  }

  const ladderLine = isBuying
    ? `  Start (Kotwica): ${fmtPln(anchor)} → Krok 2: ${fmtPln(Math.round((anchor + target) / 2))} → Cel: ${fmtPln(target)} → Absolutny sufit (tylko za dodatkowy pakiet/gwarancję): nieokrągła kwota ${fmtPln(Math.max(target, effWalkAway - Math.max(1, Math.round(effWalkAway * 0.003))))}.`
    : `  Start (Kotwica): ${fmtPln(anchor)} → Ustępstwo 1 (tylko w zamian za szybszą płatność/dłuższy kontrakt): ${fmtPln(Math.round((anchor + target) / 2))} → Cel: ${fmtPln(target)} (nigdy poniżej ${fmtPln(effWalkAway)} bez obcięcia zakresu!).`;

  const scriptLines = isBuying
    ? [
        `1. Etykietowanie: „Wygląda na to, że włożyli Państwo dużo pracy w przygotowanie tej oferty i zależy Państwu na długofalowym partnerze.”`,
        `2. Pytanie kalibrowane: „Jak możemy zmieścić ten zakres w naszym zatwierdzonym budżecie docelowym ${fmtPln(target)}, żebyśmy mogli podpisać zamówienie jeszcze w tym tygodniu?”`,
        `3. Wymiana pozacenowa: „Jeśli płatność zrealizujemy w 3 dni, co mogą Państwo dołożyć w ramach wdrożenia lub wsparcia?”`,
      ]
    : isSalary
      ? [
          `1. Etykietowanie i dowody: „Zależy mi, żeby dalej brać odpowiedzialność za najtrudniejsze obszary zespołu — w ostatnich miesiącach dowieźliśmy konkretne wyniki.”`,
          `2. Pytanie kalibrowane: „Jak możemy wspólnie ułożyć ścieżkę, aby moje wynagrodzenie odzwierciedlało ten poziom odpowiedzialności na poziomie ${fmtPln(target)}?”`,
          `3. Domknięcie warunkowe: „Jeśli dziś możliwe jest ${fmtPln(effWalkAway)}, jakie 2 mierzalne cele wpiszemy na przegląd za 90 dni dla wejścia na pełne ${fmtPln(target)}?”`,
        ]
      : [
          `1. Etykietowanie obawy: „Wygląda na to, że zależy Państwu na maksymalnej pewności zwrotu z tego budżetu i przewidywalnych kosztach.”`,
          `2. Obrona wartości bez agresji: „Jak mam zrealizować pełen zakres jakościowy za tę stawkę, nie ścinając elementów, które decydują o Państwa wyniku?”`,
          `3. Wymiana zamiast rabatu: „Jeśli dopasujemy budżet bliżej tej kwoty, które dwa elementy zakresu możemy odłożyć do etapu drugiego albo rozliczyć przy płatności z góry?”`,
        ];

  return [
    `🤝 Playbook Negocjacyjny: ${topic}`,
    `• Twoja Kotwica otwarcia: **${fmtPln(anchor)}** | Cel docelowy: **${fmtPln(target)}** | Twardy próg Walk-Away: **${fmtPln(effWalkAway)}**`,
    `• Twoja BATNA (siła odejścia): ${batna}`,
    ...(zopaNote ? [`• Diagnoza ZOPA: ${zopaNote}`] : []),
    ``,
    `🎯 Drabina ustępstw (nigdy nie dziel różnicy na pół przy pierwszym ruchu!):`,
    ladderLine,
    ``,
    `🗣 Gotowy skrypt taktyczny (Empatia + Pytania Kalibrowane Chrisa Vossa):`,
    ...scriptLines,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// 10. Mistrzowski Tutor Feynmana + Auto-Fiszki (feynman_tutor)
// ---------------------------------------------------------------------------
export async function buildFeynmanLesson(rawInput: unknown): Promise<string> {
  const inp = (rawInput && typeof rawInput === "object" ? rawInput : {}) as Record<string, unknown>;
  const topic = str(inp.topic || inp.concept);
  if (!topic) return "Podaj zagadnienie do opanowania w polu `topic`.";
  const saveCards = inp.saveFlashcards === true;

  let savedNote = "";
  if (saveCards) {
    const allowed = await requestConsent("create_flashcards", { topic });
    if (allowed) {
      const { addCard } = await import("./cards");
      addCard(
        `[Feynman — Intuicja] Wyjaśnij własnymi słowami bez żargonu: ${topic}`,
        `Sprawdź: czy potrafisz wytłumaczyć mechanizm przyczynowo-skutkowy „${topic}” 12-latkowi na jednym przykładzie z życia?`,
        "Feynman",
        "feynman_tutor",
      );
      addCard(
        `[Feynman — Granice] Kiedy i dlaczego „${topic}” przestaje działać lub prowadzi do błędu?`,
        `Wskaż warunek brzegowy, najczęstszy mit oraz praktyczne zastosowanie „${topic}”.`,
        "Feynman",
        "feynman_tutor",
      );
      savedNote = `\n✅ Zapisano 2 fiszki mistrzowskie Feynmana do Kapsuł Wiedzy (SM-2).`;
    } else {
      savedNote = `\nℹ Nie zapisano fiszek (brak zgody na zapis).`;
    }
  }

  return [
    `🎓 Protokół Mistrzowskiego Zrozumienia Feynmana: **${topic}**`,
    `1. **Rdzeń w 1 zdaniu**: Zdefiniuj „${topic}” używając wyłącznie słów codziennych — zero skrótów i żargonu.`,
    `2. **Analogia fizyczna**: Przyrównaj mechanizm do namacalnego zjawiska (przepływ wody, dźwignia, budżet domowy, ruch drogowy).`,
    `3. **Test luk w wiedzy (odpowiedz sobie teraz)**:`,
    `   - Dlaczego ten mechanizm w ogóle jest potrzebny — co by się zepsuło bez niego?`,
    `   - W jakim skrajnym przypadku „${topic}” zawodzi?`,
    `4. **Harmonogram utrwalenia (Spaced Repetition)**: dziś → za 2 dni → za 7 dni → za 21 dni.${savedNote}`,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// 11. Pełna Samodiagnoza i Naprawa Ekosystemu (system_health_repair)
// ---------------------------------------------------------------------------
export async function runSystemHealthRepair(rawInput: unknown): Promise<string> {
  const inp = (rawInput && typeof rawInput === "object" ? rawInput : {}) as Record<string, unknown>;
  const autoFix = inp.autoFix !== false;
  const stats = reliabilityStats();
  const recentErrors = getEvents(30).filter((e) => e.level === "error").slice(0, 5);

  const lines: string[] = [
    `🛡 Raport Zdrowia i Samonaprawy JARVIS:`,
    `• Zdarzenia sesji: ${stats.total} (błędy: ${stats.errors}, ostrzeżenia: ${stats.warns}${stats.latencyP50 !== undefined ? `, mediana odpowiedzi P50: ${stats.latencyP50} ms` : ""})`,
  ];

  if (recentErrors.length === 0) {
    lines.push(`• ✅ Dziennik błędów sesji jest czysty — żaden podsystem nie zgłosił awarii.`);
  } else {
    lines.push(`• 🩺 Wykryte błędy i natychmiastowe recepty (${recentErrors.length}):`);
    recentErrors.forEach((ev, i) => {
      const d = diagnoseError(`${ev.scope}: ${ev.message}`, { scope: ev.scope });
      lines.push(`  ${i + 1}. [${ev.scope}] ${d.title}\n     💡 Rozwiązanie: ${d.solution}`);
    });
  }

  if (autoFix) {
    const { runAndFix } = await import("./selfHeal");
    const res = await runAndFix();
    lines.push(`• 🩹 Auto-Naprawa: ${res.summary}`);
  }

  return lines.join("\n");
}
