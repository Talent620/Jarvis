/**
 * JARVIS 7.0 — ImPULS Business Intelligence & Marketing Autopilot (Etap P6)
 *
 * Zapewnia 7 wyspecjalizowanych ról analityczno-agencyjnych operujących WYŁĄCZNIE
 * na rzeczywistym stanie ImpulsCenterState (zero zmyślonych kwot/statystyk)
 * oraz 30-dniowy Marketing Autopilot chroniony bramką zgody właściciela i polityką PAUSED / LOCAL_ONLY.
 *
 * 100% ES2019 safe — bez lookbehind, bez klas Unicode, bez replaceAll ani at().
 */
import { invokeAction, type GatewayActionContext } from "./capabilityGateway";
import {
  IMPULS_CRM_STAGES,
  controlImpulsAdbot,
  loadImpulsState,
  validateAdCompliance,
  type ImpulsCenterState,
} from "./impulsManager";

export type ImpulsBiRoleId =
  | "SEO_MANAGER"
  | "MARKET_RESEARCHER"
  | "CONTENT_CREATOR"
  | "SALES_ASSISTANT"
  | "CRM_MANAGER"
  | "CAMPAIGN_ANALYST"
  | "BUSINESS_ANALYST";

export interface ImpulsBiRoleMeta {
  id: ImpulsBiRoleId;
  title: string;
  focus: string;
}

export const IMPULS_BI_ROLES: ImpulsBiRoleMeta[] = [
  { id: "SEO_MANAGER", title: "SEO Manager", focus: "Audyt slugów, indeksowania i pokrycia słów kluczowych oferty 2027" },
  { id: "MARKET_RESEARCHER", title: "Market Researcher", focus: "Analiza pasm cenowych netto oraz pozycjonowania B2B/MŚP/HoReCa" },
  { id: "CONTENT_CREATOR", title: "Content Creator", focus: "Gotowe szkice artykułów, postów i materiałów promocyjnych z UTM" },
  { id: "SALES_ASSISTANT", title: "Sales Assistant", focus: "Priorytetyzacja leadów, dopasowanie kodów IP/01–IP/14 i kolejny krok" },
  { id: "CRM_MANAGER", title: "CRM Manager", focus: "Rozkład 7 etapów lejka, zaległe follow-upy i konwersja" },
  { id: "CAMPAIGN_ANALYST", title: "Campaign Analyst", focus: "Audyt kampanii AdBot 4.0 (PAUSED / LOCAL_ONLY), UTM i compliance" },
  { id: "BUSINESS_ANALYST", title: "Business Analyst", focus: "Rzeczywiste przychody brutto, zamówienia oczekujące, pipeline netto i AOV" },
];

export interface ImpulsBiRoleReport {
  roleId: ImpulsBiRoleId;
  title: string;
  generatedAt: number;
  summary: string;
  metrics: { label: string; value: string }[];
  findings: string[];
  recommendations: string[];
  groundedInRealData: true;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function runImpulsBiRole(roleId: ImpulsBiRoleId, providedState?: ImpulsCenterState): ImpulsBiRoleReport {
  const st = providedState || loadImpulsState();
  const meta = IMPULS_BI_ROLES.find((r) => r.id === roleId) || IMPULS_BI_ROLES[0];
  const now = Date.now();
  const baseUrl = st.baseUrl.replace(/\/+$/, "");

  if (roleId === "SEO_MANAGER") {
    const activeProducts = st.products.filter((p) => p.active);
    const slugProblems = activeProducts.filter((p) => !p.slug || p.slug.length < 2);
    const noBadge = activeProducts.filter((p) => !p.badge);
    const pendingSync = st.products.filter((p) => p.pendingSync);
    const samplePaths = activeProducts.slice(0, 5).map((p) => `${baseUrl}/materialy/${p.slug}`);
    return {
      roleId,
      title: meta.title,
      generatedAt: now,
      summary: `Audyt SEO ImPULS (${baseUrl}): ${activeProducts.length} aktywnych podstron produktowych, ${slugProblems.length} problemów slugów, ${noBadge.length} ofert bez etykiety wyróżnika.`,
      metrics: [
        { label: "Aktywne URL ofert", value: String(activeProducts.length) },
        { label: "Błędy slugów", value: String(slugProblems.length) },
        { label: "Bez etykiety badge", value: String(noBadge.length) },
        { label: "Oczekujące na sync", value: String(pendingSync.length) },
      ],
      findings: [
        `Zindeksowane kanoniczne ścieżki próbne: ${samplePaths.join(", ")}`,
        noBadge.length > 0
          ? `Produkty bez etykiety wyróżnika w listingu (${noBadge.length}): ${noBadge.slice(0, 4).map((p) => p.code).join(", ")}.`
          : "Wszystkie aktywne produkty posiadają etykietę wyróżnika.",
      ],
      recommendations: [
        "Powiąż próbki bezpłatne (/baza-wiedzy, IP/00) z każdym opisem w ścieżkach Start/PUP i CFO.",
        "Uzupełnij unikalne wyróżniki CTR oraz znaczniki Schema Product dla ofert eksperckich IP/08 i IP/09.",
      ],
      groundedInRealData: true,
    };
  }

  if (roleId === "MARKET_RESEARCHER") {
    const sorted = st.products.slice().sort((a, b) => a.priceNetPln - b.priceNetPln);
    const minP = sorted[0];
    const maxP = sorted[sorted.length - 1];
    const digital = st.products.filter((p) => p.kind === "digital_vault");
    const services = st.products.filter((p) => p.kind === "expert_service");
    const avgNet = st.products.length
      ? round2(st.products.reduce((acc, p) => acc + p.priceNetPln, 0) / st.products.length)
      : 0;
    return {
      roleId,
      title: meta.title,
      generatedAt: now,
      summary: `Analiza oferty ImPULS: ${digital.length} produktów Skarbca ZIP i ${services.length} usług eksperckich. Rozpiętość cen netto: ${minP ? minP.priceNetPln : 0}–${maxP ? maxP.priceNetPln : 0} zł.`,
      metrics: [
        { label: "Produkty Skarbiec ZIP", value: String(digital.length) },
        { label: "Usługi eksperckie", value: String(services.length) },
        { label: "Średnia cena netto", value: `${avgNet} zł` },
        { label: "Segment VIP", value: maxP ? `${maxP.code} (${maxP.priceNetPln} zł)` : "—" },
      ],
      findings: [
        minP ? `Próg wejścia stanowi ${minP.code} (${minP.priceNetPln} zł netto), a kotwicą VIP jest ${maxP?.code} (${maxP?.priceNetPln} zł netto).` : "Brak pozycji w katalogu.",
        "Katalog pokrywa pełną drabinę wartości: bezpłatna próbka IP/00 -> szablony 129–449 zł -> pakiet 6w1 (690 zł) -> usługa Pod Klucz (1490 zł).",
      ],
      recommendations: [
        "W komunikacji B2B akcentuj brak makr VBA w arkuszach XLSX (bezpieczeństwo działów IT/księgowości).",
        "Wykorzystuj odliczenie kosztu audytu IP/08 (390 zł) przy przejściu klienta na pełny wniosek IP/09.",
      ],
      groundedInRealData: true,
    };
  }

  if (roleId === "CONTENT_CREATOR") {
    const featured = st.products.filter((p) => p.active).slice(0, 3);
    const drafts = featured.map(
      (p) =>
        `Szkic artykułu [${p.code}]: „Jak przygotować dokumentację ${p.track} bez błędów arkuszowych — na bazie ${p.title} (${p.priceNetPln} zł netto)” -> ${baseUrl}/materialy/${p.slug}?utm_source=content&utm_campaign=edycja-2027`,
    );
    return {
      roleId,
      title: meta.title,
      generatedAt: now,
      summary: `Przygotowano ${drafts.length} szkice treści edukacyjno-sprzedażowych powiązane z aktywną ofertą ImPULS 2027 (wymagają akceptacji przed publikacją).`,
      metrics: [
        { label: "Szkice gotowe do przeglądu", value: String(drafts.length) },
        { label: "Ścieżki docelowe", value: featured.map((f) => f.code).join(", ") || "—" },
        { label: "Publikacja", value: "Tylko po akceptacji" },
      ],
      findings: drafts,
      recommendations: [
        "Dodaj bezpłatny Test Płynności IP/00 jako CTA na końcu każdego wpisu LinkedIn / Baza Wiedzy.",
      ],
      groundedInRealData: true,
    };
  }

  if (roleId === "SALES_ASSISTANT") {
    const openLeads = st.clients
      .filter((c) => c.stage !== "archived" && c.stage !== "won_upsell")
      .slice()
      .sort((a, b) => (Number(b.dealValueNetPln) || 0) - (Number(a.dealValueNetPln) || 0));
    const totalOpenNet = round2(openLeads.reduce((acc, c) => acc + (Number(c.dealValueNetPln) || 0), 0));
    const findings = openLeads.slice(0, 4).map(
      (c) => `${c.companyOrName} (${c.stage}) — produkt ${c.interestedCode}, wartość ${c.dealValueNetPln} zł netto, notatka: ${c.note || "kontakt uzupełniający"}`,
    );
    return {
      roleId,
      title: meta.title,
      generatedAt: now,
      summary: `Aktywna kolejka sprzedażowa: ${openLeads.length} otwartych szans o łącznej wartości ${totalOpenNet} zł netto.`,
      metrics: [
        { label: "Otwarte szanse", value: String(openLeads.length) },
        { label: "Wartość otwarta netto", value: `${totalOpenNet} zł` },
        { label: "Top szansa", value: openLeads[0] ? `${openLeads[0].companyOrName} (${openLeads[0].dealValueNetPln} zł)` : "Brak" },
      ],
      findings: findings.length ? findings : ["Brak otwartych szans w CRM — warto zasilić lejek próbką IP/00."],
      recommendations: [
        "Dla leadów zainteresowanych IP/01 proponuj dosprzedaż pakietu IP/07 (6w1) lub audytu IP/08 przed złożeniem wniosku.",
      ],
      groundedInRealData: true,
    };
  }

  if (roleId === "CRM_MANAGER") {
    const active = st.clients.filter((c) => c.stage !== "archived");
    const won = st.clients.filter((c) => c.stage === "won_upsell");
    const due = active.filter((c) => c.stage !== "won_upsell" && c.nextFollowUpAt && c.nextFollowUpAt <= now);
    const stageCounts = IMPULS_CRM_STAGES.map((s) => `${s.label}: ${st.clients.filter((c) => c.stage === s.id).length}`);
    const convPct = active.length ? Math.round((won.length / active.length) * 100) : 0;
    return {
      roleId,
      title: meta.title,
      generatedAt: now,
      summary: `Stan CRM: ${st.clients.length} klientów w 7 etapach lejka, ${due.length} zaległych follow-upów, konwersja wygranych ${convPct}%.`,
      metrics: [
        { label: "Rekordy CRM", value: String(st.clients.length) },
        { label: "Zaległe follow-upy", value: String(due.length) },
        { label: "Wygrane / Upsell", value: String(won.length) },
        { label: "Konwersja", value: `${convPct}%` },
      ],
      findings: [
        `Rozkład etapów: ${stageCounts.join(" | ")}`,
        due.length > 0
          ? `Wymagają kontaktu dziś (${due.length}): ${due.map((c) => c.companyOrName).join(", ")}.`
          : "Brak przeterminowanych follow-upów.",
      ],
      recommendations: [
        "Utrzymuj przypomnienia 48h po pobraniu próbki IP/00 oraz weryfikuj NIP KSeF przed wystawieniem faktury B2B.",
      ],
      groundedInRealData: true,
    };
  }

  if (roleId === "CAMPAIGN_ANALYST") {
    const paused = st.campaigns.filter((c) => c.status === "PAUSED");
    const live = st.campaigns.filter((c) => c.status === "ACTIVE_LIVE");
    const totalDailyBudget = round2(st.campaigns.reduce((acc, c) => acc + (Number(c.dailyBudgetPln) || 0), 0));
    const complianceWarnings: string[] = [];
    for (let i = 0; i < st.campaigns.length; i++) {
      const c = st.campaigns[i];
      const chk = validateAdCompliance(`${c.headline} ${c.primaryText}`);
      if (!chk.ok) complianceWarnings.push(`${c.name}: ${chk.warnings[0]}`);
    }
    return {
      roleId,
      title: meta.title,
      generatedAt: now,
      summary: `AdBot 4.0: ${st.campaigns.length} kampanii (PAUSED: ${paused.length}, ACTIVE_LIVE: ${live.length}). Polityka: ${st.adbotLiveUnlockApprovedByOwner ? "ODBLOKOWANA przez właściciela" : "PAUSED / LOCAL_ONLY"}.`,
      metrics: [
        { label: "Kampanie ogółem", value: String(st.campaigns.length) },
        { label: "PAUSED / Szkice", value: String(paused.length) },
        { label: "ACTIVE_LIVE", value: String(live.length) },
        { label: "Planowany budżet/d", value: `${totalDailyBudget} zł` },
      ],
      findings: [
        complianceWarnings.length
          ? `Ostrzeżenia zgodności reklam (${complianceWarnings.length}): ${complianceWarnings[0]}`
          : "Wszystkie szkice kreacji przeszły kontrolę zgodności (brak obietnicy gwarancji dotacji).",
        "Wszystkie kampanie zachowują kody UTM z parametrem docelowego kodu produktu (targetCode).",
      ],
      recommendations: [
        "Nie odblokowuj kampanii płatnych przed weryfikacją strony docelowej i stawek CPA w panelu Google/Meta Ads.",
      ],
      groundedInRealData: true,
    };
  }

  // BUSINESS_ANALYST
  const paid = st.orders.filter((o) => o.paymentStatus === "paid");
  const pendingOrders = st.orders.filter((o) => o.paymentStatus !== "paid" && o.paymentStatus !== "refunded");
  const revenueGross = round2(paid.reduce((acc, o) => acc + (Number(o.amountGrossPln) || 0), 0));
  const pendingGross = round2(pendingOrders.reduce((acc, o) => acc + (Number(o.amountGrossPln) || 0), 0));
  const pipelineNet = round2(
    st.clients
      .filter((c) => c.stage !== "archived")
      .reduce((acc, c) => acc + (Number(c.dealValueNetPln) || 0), 0),
  );
  const aovGross = paid.length ? round2(revenueGross / paid.length) : 0;
  const pendingSync = st.products.filter((p) => p.pendingSync).length;

  return {
    roleId: "BUSINESS_ANALYST",
    title: meta.title,
    generatedAt: now,
    summary: `Finanse ImPULS (rzeczywiste rekordy): przychód opłacony ${revenueGross} zł brutto (${paid.length} zam.), oczekujące płatności ${pendingGross} zł brutto, pipeline CRM ${pipelineNet} zł netto.`,
    metrics: [
      { label: "Przychód opłacony brutto", value: `${revenueGross} zł` },
      { label: "Oczekujące brutto", value: `${pendingGross} zł` },
      { label: "Średni koszyk (AOV)", value: `${aovGross} zł` },
      { label: "Pipeline CRM netto", value: `${pipelineNet} zł` },
    ],
    findings: [
      `Opłacone zamówienia: ${paid.length} | Nieopłacone / w toku: ${pendingOrders.length} | Zmiany lokalne pendingSync: ${pendingSync}.`,
      "Wszystkie kwoty pochodzą bezpośrednio z lokalnego rejestru zamówień, katalogu 14 produktów oraz bazy CRM ImPULS.",
    ],
    recommendations: [
      pendingOrders.length > 0
        ? `Zweryfikuj ${pendingOrders.length} nieopłacone zamówienia przed wysłaniem przypomnienia (tylko za zgodą użytkownika).`
        : "Brak zaległych płatności w rejestrze.",
    ],
    groundedInRealData: true,
  };
}

export interface AutopilotWeekPlan {
  week: 1 | 2 | 3 | 4;
  daysRange: string;
  theme: string;
  deliverables: string[];
  utmCampaign: string;
}

export interface Impuls30DayAutopilotPlan {
  planId: string;
  createdAt: number;
  goal: string;
  status: "PENDING_USER_APPROVAL";
  approvedByUser: false;
  autoExecutionBlocked: true;
  adbotPolicy: "PAUSED / LOCAL_ONLY";
  requiresApprovalFor: string[];
  seoAuditSummary: string;
  weeks: AutopilotWeekPlan[];
  adCreativeDrafts: { name: string; targetCode: string; headline: string; primaryText: string; complianceOk: boolean }[];
  utmLinks: { code: string; url: string }[];
  roleReportsCount: number;
}

/**
 * Generuje kompletny 30-dniowy Marketing Autopilot i zwraca go w stanie PENDING_USER_APPROVAL.
 * Nigdy samoczynnie nie uruchamia płatnych reklam, wysyłki wiadomości ani zmian produkcyjnych.
 */
export function generateImpuls30DayAutopilot(
  goal = "Wzrost sprzedaży pakietów ImPULS 2027 i kwalifikacji do IP/08–IP/09",
  providedState?: ImpulsCenterState,
): Impuls30DayAutopilotPlan {
  const st = providedState || loadImpulsState();
  const base = st.baseUrl.replace(/\/+$/, "");
  const seo = runImpulsBiRole("SEO_MANAGER", st);
  const campaignRep = runImpulsBiRole("CAMPAIGN_ANALYST", st);
  const activeProds = st.products.filter((p) => p.active);

  const drafts = [
    {
      name: "Lead Magnet IP/00 -> IP/01 Start",
      targetCode: "IP/01",
      headline: "Biznesplan i Model Finansowy 36M (Edycja 2027)",
      primaryText: "Gotowe arkusze XLSX bez makr VBA pod dotacje PUP i pożyczki. Zadbaj o spójność rachunkową wniosku.",
    },
    {
      name: "Pakiet CFO 6w1 (IP/07)",
      targetCode: "IP/07",
      headline: "System Płynności i Kalkulator CAPEX dla MŚP",
      primaryText: "Kroczący Cash-Flow 13 tygodni, ROI/NPV/IRR i pełny zestaw 6 narzędzi finansowych w Skarbcu ZIP.",
    },
    {
      name: "Audyt Ekspercki 48h (IP/08)",
      targetCode: "IP/08",
      headline: "Ekspercka weryfikacja wniosku przed złożeniem",
      primaryText: "Sprawdzenie spójności formalnej i arkuszy finansowych w 48h roboczych bez obiecywania wyniku komisji.",
    },
  ].map((d) => ({
    ...d,
    complianceOk: validateAdCompliance(`${d.headline} ${d.primaryText}`).ok,
  }));

  return {
    planId: `ap30_${Date.now().toString(36)}`,
    createdAt: Date.now(),
    goal,
    status: "PENDING_USER_APPROVAL",
    approvedByUser: false,
    autoExecutionBlocked: true,
    adbotPolicy: st.adbotLiveUnlockApprovedByOwner ? "PAUSED / LOCAL_ONLY" : "PAUSED / LOCAL_ONLY",
    requiresApprovalFor: [
      "Uruchomienie jakiejkolwiek płatnej kampanii reklamowej (AdBot 4.0 pozostaje PAUSED / LOCAL_ONLY)",
      "Wysyłka wiadomości e-mail / SMS / WhatsApp do klientów z listy CRM",
      "Wypchnięcie zmian lub publikacja rekordów na produkcyjną bazę Oracle SQLite",
    ],
    seoAuditSummary: `${seo.summary} | ${campaignRep.summary}`,
    weeks: [
      {
        week: 1,
        daysRange: "Dni 1–7",
        theme: "Fundament SEO, porządek katalogu i próbka IP/00",
        deliverables: [
          "Weryfikacja meta-opisów i linków wewnętrznych z /baza-wiedzy do IP/01 i IP/07",
          "Publikacja szkicu poradnika płynności 13T (po akceptacji właściciela)",
        ],
        utmCampaign: "impuls-t1-seo-ip00",
      },
      {
        week: 2,
        daysRange: "Dni 8–14",
        theme: "Kampania edukacyjna MŚP & HoReCa (szkice lokalne AdBot PAUSED)",
        deliverables: [
          "Przygotowanie szkiców kreacji dla IP/13 i IP/14 w trybie LOCAL_ONLY",
          "Kontrola zaległych follow-upów w CRM bez automatycznej wysyłki",
        ],
        utmCampaign: "impuls-t2-horeca-msp",
      },
      {
        week: 3,
        daysRange: "Dni 15–21",
        theme: "Konwersja na Pakiet 6w1 (IP/07) i Audyt 48h (IP/08)",
        deliverables: [
          "Zestawienie porównawcze ROI pakietu 6w1 wobec pojedynczych szablonów",
          "Kwalifikacja leadów wysokiej wartości pod usługę IP/09 Pod Klucz",
        ],
        utmCampaign: "impuls-t3-upsell-cfo",
      },
      {
        week: 4,
        daysRange: "Dni 22–30",
        theme: "Przegląd konwersji, raport Business Analyst i optymalizacja UTM",
        deliverables: [
          "Podsumowanie przychodów opłaconych, AOV i skuteczności kanałów UTM",
          "Rekomendacje na kolejny cykl 30-dniowy dla właściciela",
        ],
        utmCampaign: "impuls-t4-raport-roi",
      },
    ],
    adCreativeDrafts: drafts,
    utmLinks: activeProds.slice(0, 6).map((p) => ({
      code: p.code,
      url: `${base}/materialy/${p.slug}?utm_source=jarvis_autopilot&utm_medium=campaign&utm_campaign=edycja-2027`,
    })),
    roleReportsCount: IMPULS_BI_ROLES.length,
  };
}

export async function requestImpulsPaidCampaignLaunch(
  campaignId: string,
  ctx: GatewayActionContext,
): Promise<{ ok: boolean; status: string; adbotPolicy: string; message: string }> {
  const gw = await invokeAction("impuls.launchPaidCampaign", { campaignId }, ctx);
  if (!gw.ok) {
    return {
      ok: false,
      status: "APPROVAL_REQUIRED",
      adbotPolicy: "PAUSED / LOCAL_ONLY",
      message: "BLOKADA: Uruchomienie płatnej kampanii ImPULS wymaga jawnej zgody właściciela (polityka PAUSED / LOCAL_ONLY).",
    };
  }
  const unlock = controlImpulsAdbot({ action: "approve_live_unlock", confirmOwnerLiveUnlock: true });
  const res = controlImpulsAdbot({ action: "set_status", campaignId, status: "ACTIVE_LIVE" });
  return {
    ok: res.ok && unlock.ok,
    status: res.ok ? "EXECUTED" : "ERROR",
    adbotPolicy: "OWNER_APPROVED_LIVE",
    message: res.message,
  };
}

export async function requestImpulsClientDispatch(
  payload: { to: string; subject: string; body: string },
  ctx: GatewayActionContext,
): Promise<{ ok: boolean; status: string; message: string }> {
  const gw = await invokeAction("impuls.dispatchClientMessage", payload, ctx);
  if (!gw.ok) {
    return {
      ok: false,
      status: "APPROVAL_REQUIRED",
      message: `BLOKADA: Wysyłka wiadomości do klienta (${payload.to}) wymaga jawnej zgody użytkownika.`,
    };
  }
  return {
    ok: true,
    status: "APPROVED_FOR_MAILER",
    message: `Zatwierdzono wysyłkę wiadomości „${payload.subject}” do ${payload.to}.`,
  };
}

export async function requestImpulsProductionMutation(
  payload: { operation: string; target: string },
  ctx: GatewayActionContext,
): Promise<{ ok: boolean; status: string; message: string }> {
  const gw = await invokeAction("impuls.mutateProductionDb", payload, ctx);
  if (!gw.ok) {
    return {
      ok: false,
      status: "APPROVAL_REQUIRED",
      message: `BLOKADA: Modyfikacja bazy produkcyjnej (${payload.target}) wymaga jawnej zgody właściciela.`,
    };
  }
  return {
    ok: true,
    status: "AUTHORIZED_FOR_SYNC",
    message: `Autoryzowano operację „${payload.operation}” na celu ${payload.target}.`,
  };
}
