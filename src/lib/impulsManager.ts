// Centrum Zarządzania A–Z dla platformy ImPULS Finanse | Akademia (Next.js 15 / Prisma SQLite WAL / AdBot 4.0).
// Katalog 14 produktów MASTER v2.1 (Edycja 2027), 7-etapowy CRM z NIP KSeF, zamówienia, AdBot PAUSED/LOCAL_ONLY,
// generator UTM + QR oraz autonomiczny strażnik JARVIS.
// 100% ES2019 / Chrome 79 safe (bez regex lookbehind i bez klas właściwości Unicode).

import QRCode from "qrcode";
import { desktop } from "./desktop";
import { store, uid } from "./store";

export const IMPULS_DEFAULT_BASE_URL = "https://impuls-akademia.51.170.224.195.sslip.io";
export const IMPULS_ORACLE_HOST = "ubuntu@51.170.224.195";
export const IMPULS_ORACLE_DIR = "/opt/impuls-akademia";
export const IMPULS_REPO_SLUG = "Talent620/impuls-akademia";
export const IMPULS_REPO_BRANCH = "ai-studio-orchestration";
export const IMPULS_STORAGE_KEY = "jarvis.impuls.center.v1";

export type ImpulsCrmStage =
  | "new_brief"
  | "qualification"
  | "offer_sent"
  | "awaiting_payment"
  | "fulfillment"
  | "won_upsell"
  | "archived";

export const IMPULS_CRM_STAGES: { id: ImpulsCrmStage; label: string; short: string; color: string }[] = [
  { id: "new_brief", label: "1. Nowy brief / zapytanie", short: "Brief", color: "#38bdf8" },
  { id: "qualification", label: "2. Kwalifikacja dotacji / B2B", short: "Kwalifikacja", color: "#818cf8" },
  { id: "offer_sent", label: "3. Wysłana oferta / próbka IP/00", short: "Oferta", color: "#c084fc" },
  { id: "awaiting_payment", label: "4. Oczekuje na płatność", short: "Płatność", color: "#f59e0b" },
  { id: "fulfillment", label: "5. Realizacja / Skarbiec ZIP", short: "Realizacja", color: "#22d3ee" },
  { id: "won_upsell", label: "6. Opłacony · Upsell PRO/48h", short: "Wygrany", color: "#10b981" },
  { id: "archived", label: "7. Zamrożony / Archiwum", short: "Archiwum", color: "#64748b" },
];

export type ImpulsProductKind = "digital_vault" | "expert_service";

export interface ImpulsProduct {
  code: string;
  slug: string;
  title: string;
  track: string;
  kind: ImpulsProductKind;
  priceNetPln: number;
  vatRate: number;
  priceGrossPln: number;
  active: boolean;
  badge?: string;
  vaultArchiveName: string;
  filesSummary: string;
  updatedAt: number;
  pendingSync?: boolean;
}

export interface ImpulsClient {
  id: string;
  companyOrName: string;
  contactPerson: string;
  email: string;
  phone: string;
  nip?: string;
  customerMode: "B2B_KSEF" | "B2C";
  stage: ImpulsCrmStage;
  interestedCode: string;
  dealValueNetPln: number;
  source: string;
  nextFollowUpAt?: number;
  note: string;
  linkedLeadId?: string;
  createdAt: number;
  updatedAt: number;
}

export type ImpulsPaymentStatus = "paid" | "pending_transfer" | "pending_online" | "overdue" | "refunded";

export interface ImpulsOrder {
  id: string;
  orderNumber: string;
  accessKey: string;
  buyerName: string;
  buyerEmail: string;
  nip?: string;
  customerMode: "B2B_KSEF" | "B2C";
  productCodes: string[];
  amountNetPln: number;
  amountGrossPln: number;
  paymentMethod: "przelew_tradycyjny" | "stripe_online" | "faktura_proforma";
  paymentStatus: ImpulsPaymentStatus;
  invoiceNumber?: string;
  ksefStatus: "nie_wymaga" | "do_wystawienia" | "wyslano_ksef";
  createdAt: number;
  paidAt?: number;
}

export type ImpulsAdStatus = "PAUSED" | "LOCAL_DRAFT" | "ACTIVE_LIVE";

export interface ImpulsAdCampaign {
  id: string;
  name: string;
  platform: "Google Ads" | "Meta Ads" | "LinkedIn";
  targetCode: string;
  status: ImpulsAdStatus;
  policyMode: "LOCAL_ONLY";
  dailyBudgetPln: number;
  headline: string;
  primaryText: string;
  keywords: string[];
  targetCpaPln: number;
  complianceWarning?: string;
  updatedAt: number;
}

export interface ImpulsLiveAuditSnapshot {
  ok: boolean;
  status: string;
  checkedAt: number;
  origin: string;
  health: {
    httpStatus: number;
    latencyMs: number;
    status: string;
    db: string;
    dbLatencyMs: number | null;
    storage: string;
    stripeOnlineReady: boolean;
    error?: string;
  };
  tls: {
    ok: boolean;
    authorized: boolean;
    subject?: string;
    issuer?: string;
    validTo?: string;
    daysRemaining: number | null;
    error?: string;
  };
  routesTotal: number;
  routesOk: number;
  failedRoutes: { path: string; status: number; error?: string }[];
}

export interface ImpulsAuditLogEntry {
  id: string;
  at: number;
  area: "catalog" | "crm" | "orders" | "adbot" | "share" | "guardian" | "server" | "settings";
  action: string;
  detail: string;
  snapshotBefore?: string;
}

export interface ImpulsChecklistItem {
  id: string;
  label: string;
  ownerRequired: boolean;
  done: boolean;
  hint: string;
}

export interface ImpulsCenterState {
  version: 1;
  baseUrl: string;
  brandName: string;
  contactEmail: string;
  contactPhone: string;
  autonomousWatchEnabled: boolean;
  watchIntervalMin: number;
  adbotPolicy: "PAUSED_LOCAL_ONLY";
  adbotLiveUnlockApprovedByOwner: boolean;
  products: ImpulsProduct[];
  clients: ImpulsClient[];
  orders: ImpulsOrder[];
  campaigns: ImpulsAdCampaign[];
  lastAudit: ImpulsLiveAuditSnapshot | null;
  lastGuardianSummary: string;
  lastGuardianAt: number | null;
  checklist: ImpulsChecklistItem[];
  auditTrail: ImpulsAuditLogEntry[];
}

export function roundPln(n: number): number {
  return Math.round(Number(n) * 100) / 100;
}

export function calcGrossPln(netPln: number, vatRate = 23): number {
  const net = Number.isFinite(netPln) && netPln >= 0 ? netPln : 0;
  const vat = Number.isFinite(vatRate) && vatRate >= 0 ? vatRate : 23;
  return roundPln(net * (1 + vat / 100));
}

/** Walidacja polskiego NIP (10 cyfr, wagi 6,5,7,2,3,4,5,6,7, mod 11). */
export function validatePolishNip(raw: string): { valid: boolean; normalized: string; reason: string } {
  const digits = String(raw || "").replace(/[^0-9]/g, "");
  if (!digits) return { valid: false, normalized: "", reason: "Brak numeru NIP." };
  if (digits.length !== 10) return { valid: false, normalized: digits, reason: "NIP musi mieć dokładnie 10 cyfr." };
  const weights = [6, 5, 7, 2, 3, 4, 5, 6, 7];
  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    sum += Number(digits.charAt(i)) * weights[i];
  }
  const ctrl = sum % 11;
  if (ctrl === 10 || ctrl !== Number(digits.charAt(9))) {
    return { valid: false, normalized: digits, reason: "Nieprawidłowa suma kontrolna numeru NIP." };
  }
  return { valid: true, normalized: digits, reason: "NIP poprawny (KSeF B2B gotowy)." };
}

/** Walidator zgodności reklam dotacyjnych ImPULS — ostrzega przed niedozwoloną obietnicą „gwarancji dotacji". */
export function validateAdCompliance(text: string): { ok: boolean; warnings: string[] } {
  const low = String(text || "").toLowerCase();
  const warnings: string[] = [];
  if (/(?:gwarancj|gwarantuj|100%\s*pewn|na\s*100%\s*dostan|pewna\s*dotacj)/.test(low)) {
    warnings.push("Ryzyko prawne / Google Ads Policy: unikaj sformułowań obiecujących 100% gwarancję przyznania dotacji (decyzja należy do komisji PUP/PARP/BGK).");
  }
  if (/(?:za\s*darmo\s*dotacj|darmowe\s*pieniądz|pieniadze\s*bez\s*warunk)/.test(low)) {
    warnings.push("Ryzyko odrzucenia reklamy: sformułowania o „darmowych pieniądzach” naruszają politykę usług finansowych.");
  }
  return { ok: warnings.length === 0, warnings };
}

function makeProduct(
  code: string,
  slug: string,
  title: string,
  track: string,
  kind: ImpulsProductKind,
  priceNetPln: number,
  vaultArchiveName: string,
  filesSummary: string,
  badge?: string,
): ImpulsProduct {
  return {
    code,
    slug,
    title,
    track,
    kind,
    priceNetPln,
    vatRate: 23,
    priceGrossPln: calcGrossPln(priceNetPln, 23),
    active: true,
    badge,
    vaultArchiveName,
    filesSummary,
    updatedAt: Date.now(),
  };
}

export function createSeedImpulsProducts(): ImpulsProduct[] {
  return [
    makeProduct("IP/01", "p01", "Biznesplan i Model Finansowy 36M (Edycja 2027): Start Firmy, Dotacja PUP i Pożyczka", "Start / PUP / Pożyczka", "digital_vault", 129, "IP01-Biznesplan-36M-2027.zip", "XLSX 36M bez VBA + DOCX + Instrukcja PDF", "Bestseller Start"),
    makeProduct("IP/02", "p02", "System Płynności Firmy: Kroczący Cash-Flow 13 Tygodni + Budżet Inwestycji i Limity", "CFO / Płynność", "digital_vault", 199, "IP02-CashFlow-13T-2027.zip", "Kroczący Cash-Flow 13T XLSX + Alerty płynności PDF"),
    makeProduct("IP/03", "p03", "Kalkulator Opłacalności Inwestycji CAPEX: ROI, NPV, IRR, Formy Opodatkowania", "CFO / CAPEX", "digital_vault", 189, "IP03-CAPEX-ROI-NPV-IRR-2027.zip", "Model CAPEX XLSX + Porównanie opodatkowania"),
    makeProduct("IP/04", "p04", "Pakiet Wniosku Inwestycyjnego MŚP i Pożyczki UE/BGK + Kalkulator Statusu MŚP", "Inwestycje UE / BGK", "digital_vault", 329, "IP04-Wniosek-MSP-UE-BGK-2027.zip", "Status MŚP + Kryteria UE + Harmonogram XLSX/DOCX"),
    makeProduct("IP/05", "p05", "Teczka Realizacji Projektu UE: Zasada Konkurencyjności (> 80 tys. zł netto / BK2021)", "Realizacja UE / BK2021", "digital_vault", 249, "IP05-Teczka-BK2021-2027.zip", "Wzory zapytań BK2021 + Protokół wyboru ofert DOCX"),
    makeProduct("IP/06", "p06", "Pakiet Szkoleniowy KFS 2027 i BUR PARP: Dokumentacja Wnioskowa (4 Priorytety)", "KFS 2027 / BUR PARP", "digital_vault", 219, "IP06-KFS-2027-BUR-PARP.zip", "Wniosek KFS 2027 + Uzasadnienie potrzeb DOCX/XLSX"),
    makeProduct("IP/07", "p07", "Pakiet Kompletny CFO & Inwestycje MŚP 360° — Wszystkie 6 Pakietów Cyfrowych (25 Plików)", "Pakiet 6w1 CFO 360°", "digital_vault", 690, "IP07-Pakiet-Kompletny-CFO-360-2027.zip", "Komplet IP/01–IP/06 · 25 plików XLSX/DOCX/PDF", "Najwyższa marża 6w1"),
    makeProduct("IP/08", "p08", "Ekspercki Audyt Wniosku i Arkusza w 48h Roboczych (Standard IP/08-S: do 20 stron i 1 arkusz)", "Usługa Ekspercka 48h", "expert_service", 390, "USLUGA-EKSPERCKA-IP08-48H", "Raport błędów formalnych i rachunkowych (odliczany przy IP/09)", "Audyt 48h"),
    makeProduct("IP/09", "p09", "Kwalifikacja Zdolności Dotacyjnej, Architektura Projektu i Przygotowanie Wniosku Pod Klucz", "Usługa Pod Klucz", "expert_service", 1490, "USLUGA-EKSPERCKA-IP09-POD-KLUCZ", "Pełna obsługa wniosku + załączniki finansowe", "VIP Pod Klucz"),
    makeProduct("IP/13", "horeca-development", "Rozwój i Finansowanie HoReCa — Pakiet Standard (Budżet 36M, Harmonogram 18M)", "HoReCa", "digital_vault", 299, "IP13-HoReCa-Standard-2027.zip", "Budżet 36M + Harmonogram 18M + Zabezpieczenia HoReCa"),
    makeProduct("IP/14", "horeca-development-pro", "Rozwój i Finansowanie HoReCa — Pakiet PRO (+ Wypełniony Przykład Fikcyjnej Restauracji/Hotelu)", "HoReCa PRO", "digital_vault", 449, "IP14-HoReCa-PRO-2027.zip", "Pakiet HoReCa + Pełny przykład restauracji/hotelu", "PRO HoReCa"),
    makeProduct("IP/15", "sme-digital-transformation", "Cyfryzacja i Automatyzacja MŚP — Pakiet Standard (AS-IS/TO-BE, Matryca, TCO)", "Cyfryzacja MŚP", "digital_vault", 349, "IP15-Cyfryzacja-MSP-Standard-2027.zip", "Audyt AS-IS/TO-BE + Matryca AI/ERP + TCO XLSX"),
    makeProduct("IP/16", "sme-digital-transformation-pro", "Cyfryzacja i Automatyzacja MŚP — Pakiet PRO (+ 2 Wypełnione Studia Przypadków)", "Cyfryzacja MŚP PRO", "digital_vault", 590, "IP16-Cyfryzacja-MSP-PRO-2027.zip", "Cyfryzacja MŚP + 2 pełne studia przypadków Wdrożeń", "PRO Cyfryzacja"),
    makeProduct("IP/17", "horeca-cyfryzacja-pakiet-laczony", "Pakiet Łączony PRO: Rozwój HoReCa + Cyfryzacja i Automatyzacja MŚP (Komplet 15 Plików + Dokumentacja)", "Pakiet Sektorowy PRO", "digital_vault", 790, "IP17-Pakiet-Laczony-HoReCa-Cyfryzacja-PRO.zip", "HoReCa PRO + Cyfryzacja PRO · 15 plików MASTER v2.1", "Pakiet Sektorowy"),
  ];
}

export function createSeedImpulsCampaigns(): ImpulsAdCampaign[] {
  const now = Date.now();
  return [
    {
      id: "ad-horeca-pro",
      name: "HoReCa PRO & Pakiet Łączony 2027 (Search/PMax)",
      platform: "Google Ads",
      targetCode: "IP/14",
      status: "PAUSED",
      policyMode: "LOCAL_ONLY",
      dailyBudgetPln: 60,
      headline: "Model finansowy i biznesplan HoReCa 36M (Edycja 2027)",
      primaryText: "Gotowe arkusze XLSX bez makr VBA i przykłady wdrożeń dla hoteli i gastronomii. Przetestuj próbkę płynności IP/00.",
      keywords: ["biznesplan horeca", "finansowanie restauracji", "model finansowy hotelu", "dotacja horeca wzor"],
      targetCpaPln: 75,
      updatedAt: now,
    },
    {
      id: "ad-msp-cyfryzacja",
      name: "Cyfryzacja i Automatyzacja MŚP PRO (B2B)",
      platform: "LinkedIn",
      targetCode: "IP/16",
      status: "PAUSED",
      policyMode: "LOCAL_ONLY",
      dailyBudgetPln: 80,
      headline: "Cyfryzacja MŚP: AS-IS / TO-BE, TCO i studia przypadków",
      primaryText: "Uporządkuj wdrożenie ERP, AI i automatyzacji przed wnioskiem o finansowanie. Otwarte formuły Excel + faktura KSeF B2B.",
      keywords: ["cyfryzacja msp dotacja", "analiza tco automatyzacja", "as-is to-be wzor"],
      targetCpaPln: 95,
      updatedAt: now,
    },
    {
      id: "ad-start-pup",
      name: "Start Firmy i Dotacja PUP (IP/01 + IP/00 Lead Magnet)",
      platform: "Meta Ads",
      targetCode: "IP/01",
      status: "PAUSED",
      policyMode: "LOCAL_ONLY",
      dailyBudgetPln: 40,
      headline: "Biznesplan 36M do PUP i pożyczek na start — Edycja 2027",
      primaryText: "Pobierz darmowy Test Płynności i De Minimis IP/00 oraz gotowy model 36M sprawdzony bez makr VBA.",
      keywords: ["biznesplan pup wzor", "dotacja na otwarcie firmy", "kalkulator cash flow 13 tygodni"],
      targetCpaPln: 38,
      updatedAt: now,
    },
  ];
}

export function createSeedChecklist(): ImpulsChecklistItem[] {
  return [
    {
      id: "chk-ssh-pat",
      label: "Dodaj klucz SSH do Oracle Cloud oraz GitHub PAT w zakładce Serwer",
      ownerRequired: true,
      done: false,
      hint: "Pozwoli JARVIS-owi wykonywać automatyczne kopie SQLite WAL (.backup) i `git pull` gałęzi ai-studio-orchestration.",
    },
    {
      id: "chk-admin-login",
      label: "Zaloguj JARVIS-a danymi /admin do https://impuls-akademia.51.170.224.195.sslip.io",
      ownerRequired: true,
      done: false,
      hint: "Włącza dwukierunkową synchronizację zamówień, briefów i rekordów produktowych z produkcyjną bazą Prisma.",
    },
    {
      id: "chk-stripe-live",
      label: "Konfiguracja bramki Stripe Live (obecnie API zwraca stripeOnlineReady: false)",
      ownerRequired: true,
      done: false,
      hint: "Do czasu podpięcia kluczy Stripe działają bezpieczne płatności przelewem oraz odblokowanie Skarbca ZIP.",
    },
    {
      id: "chk-custom-domain",
      label: "Docelowa domena produkcyjna zamiast adresu sslip.io + certyfikat Let's Encrypt",
      ownerRequired: true,
      done: false,
      hint: "Zwiększa zaufanie klientów B2B i dostarczalność e-maili (SPF/DKIM/DMARC).",
    },
    {
      id: "chk-adbot-policy",
      label: "Polityka AdBot 4.0 PAUSED / LOCAL_ONLY aktywna (ochrona budżetu reklamowego)",
      ownerRequired: false,
      done: true,
      hint: "Reklamy pozostają lokalnie wstrzymane aż do jawnej zgody właściciela.",
    },
  ];
}

export function createDefaultImpulsState(): ImpulsCenterState {
  return {
    version: 1,
    baseUrl: IMPULS_DEFAULT_BASE_URL,
    brandName: "ImPULS Finanse | Akademia",
    contactEmail: "dotacje@impuls-finanse.pl",
    contactPhone: "+48 507 793 675",
    autonomousWatchEnabled: true,
    watchIntervalMin: 15,
    adbotPolicy: "PAUSED_LOCAL_ONLY",
    adbotLiveUnlockApprovedByOwner: false,
    products: createSeedImpulsProducts(),
    clients: [],
    orders: [],
    campaigns: createSeedImpulsCampaigns(),
    lastAudit: null,
    lastGuardianSummary: "",
    lastGuardianAt: null,
    checklist: createSeedChecklist(),
    auditTrail: [],
  };
}

let cachedState: ImpulsCenterState | null = null;
const subs = new Set<(s: ImpulsCenterState) => void>();

function cloneState(s: ImpulsCenterState): ImpulsCenterState {
  return JSON.parse(JSON.stringify(s)) as ImpulsCenterState;
}

function mergeWithSeedProducts(loaded: ImpulsProduct[] | undefined): ImpulsProduct[] {
  const seed = createSeedImpulsProducts();
  if (!Array.isArray(loaded) || !loaded.length) return seed;
  const byCode = new Map<string, ImpulsProduct>();
  for (const p of loaded) {
    if (p && p.code) byCode.set(p.code, p);
  }
  const merged: ImpulsProduct[] = [];
  for (const s of seed) {
    merged.push(byCode.get(s.code) || s);
  }
  for (const p of loaded) {
    if (p && p.code && !seed.some((s) => s.code === p.code)) merged.push(p);
  }
  return merged;
}

export function loadImpulsState(): ImpulsCenterState {
  if (cachedState) return cachedState;
  const def = createDefaultImpulsState();
  try {
    if (typeof localStorage !== "undefined") {
      const raw = localStorage.getItem(IMPULS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ImpulsCenterState>;
        cachedState = {
          ...def,
          ...parsed,
          version: 1,
          adbotPolicy: "PAUSED_LOCAL_ONLY",
          adbotLiveUnlockApprovedByOwner: Boolean(parsed.adbotLiveUnlockApprovedByOwner),
          products: mergeWithSeedProducts(parsed.products),
          clients: Array.isArray(parsed.clients) ? parsed.clients : [],
          orders: Array.isArray(parsed.orders) ? parsed.orders : [],
          campaigns: Array.isArray(parsed.campaigns) && parsed.campaigns.length ? parsed.campaigns : def.campaigns,
          checklist: Array.isArray(parsed.checklist) && parsed.checklist.length ? parsed.checklist : def.checklist,
          auditTrail: Array.isArray(parsed.auditTrail) ? parsed.auditTrail.slice(0, 150) : [],
        };
        return cachedState;
      }
    }
  } catch {
    /* użyj domyślnego stanu */
  }
  cachedState = def;
  return cachedState;
}

function saveImpulsState(next: ImpulsCenterState): void {
  cachedState = next;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(IMPULS_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    /* ignore quota errors */
  }
  subs.forEach((cb) => {
    try { cb(next); } catch { /* ignore listener errors */ }
  });
}

export function subscribeImpulsState(cb: (s: ImpulsCenterState) => void): () => void {
  subs.add(cb);
  return () => { subs.delete(cb); };
}

export function __resetImpulsStateForTests(): void {
  cachedState = null;
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(IMPULS_STORAGE_KEY);
  } catch { /* ignore */ }
}

function appendAudit(
  state: ImpulsCenterState,
  area: ImpulsAuditLogEntry["area"],
  action: string,
  detail: string,
  snapshotBefore?: unknown,
): void {
  const entry: ImpulsAuditLogEntry = {
    id: uid(),
    at: Date.now(),
    area,
    action,
    detail,
    ...(snapshotBefore !== undefined ? { snapshotBefore: JSON.stringify(snapshotBefore) } : {}),
  };
  state.auditTrail.unshift(entry);
  if (state.auditTrail.length > 150) state.auditTrail.length = 150;
}

export function updateImpulsSettings(patch: Partial<Pick<ImpulsCenterState, "baseUrl" | "brandName" | "contactEmail" | "contactPhone" | "autonomousWatchEnabled" | "watchIntervalMin">>): ImpulsCenterState {
  const cur = cloneState(loadImpulsState());
  const before = { baseUrl: cur.baseUrl, brandName: cur.brandName, contactEmail: cur.contactEmail, contactPhone: cur.contactPhone, autonomousWatchEnabled: cur.autonomousWatchEnabled };
  if (patch.baseUrl !== undefined) cur.baseUrl = String(patch.baseUrl || IMPULS_DEFAULT_BASE_URL).trim().replace(/\/+$/, "");
  if (patch.brandName !== undefined) cur.brandName = String(patch.brandName || "ImPULS Finanse | Akademia").trim();
  if (patch.contactEmail !== undefined) cur.contactEmail = String(patch.contactEmail || "").trim();
  if (patch.contactPhone !== undefined) cur.contactPhone = String(patch.contactPhone || "").trim();
  if (patch.autonomousWatchEnabled !== undefined) cur.autonomousWatchEnabled = Boolean(patch.autonomousWatchEnabled);
  if (patch.watchIntervalMin !== undefined) cur.watchIntervalMin = Math.max(5, Math.min(120, Number(patch.watchIntervalMin) || 15));
  appendAudit(cur, "settings", "Aktualizacja ustawień", `Adres: ${cur.baseUrl}`, before);
  saveImpulsState(cur);
  return cur;
}

export function toggleImpulsChecklistItem(id: string): ImpulsCenterState {
  const cur = cloneState(loadImpulsState());
  const item = cur.checklist.find((c) => c.id === id);
  if (item) {
    item.done = !item.done;
    appendAudit(cur, "server", "Checklista wdrożeniowa", `${item.label} → ${item.done ? "GOTOWE" : "DO ZROBIENIA"}`);
    saveImpulsState(cur);
  }
  return cur;
}

/** Zaktualizuj rekord produktu ImPULS (nazwa, cena netto, widoczność, Skarbiec ZIP, ścieżka, odznaka). */
export function updateImpulsProduct(
  codeOrSlug: string,
  patch: Partial<Pick<ImpulsProduct, "title" | "priceNetPln" | "vatRate" | "active" | "badge" | "vaultArchiveName" | "filesSummary" | "track">>,
): { ok: boolean; product?: ImpulsProduct; error?: string } {
  const key = String(codeOrSlug || "").trim().toLowerCase();
  const cur = cloneState(loadImpulsState());
  const prod = cur.products.find(
    (p) => p.code.toLowerCase() === key || p.slug.toLowerCase() === key,
  );
  if (!prod) {
    return { ok: false, error: `Nie znaleziono produktu ImPULS dla klucza „${codeOrSlug}”.` };
  }
  const before = { ...prod };
  if (patch.title !== undefined && String(patch.title).trim()) prod.title = String(patch.title).trim();
  if (patch.track !== undefined && String(patch.track).trim()) prod.track = String(patch.track).trim();
  if (patch.badge !== undefined) prod.badge = String(patch.badge).trim() || undefined;
  if (patch.vaultArchiveName !== undefined && String(patch.vaultArchiveName).trim()) prod.vaultArchiveName = String(patch.vaultArchiveName).trim();
  if (patch.filesSummary !== undefined) prod.filesSummary = String(patch.filesSummary).trim();
  if (patch.active !== undefined) prod.active = Boolean(patch.active);
  if (patch.vatRate !== undefined && Number.isFinite(Number(patch.vatRate))) {
    prod.vatRate = Math.max(0, Math.min(30, Number(patch.vatRate)));
  }
  if (patch.priceNetPln !== undefined) {
    const net = Number(patch.priceNetPln);
    if (!Number.isFinite(net) || net < 0 || net > 100000) {
      return { ok: false, error: "Cena netto musi mieścić się w przedziale 0–100 000 zł." };
    }
    prod.priceNetPln = roundPln(net);
  }
  prod.priceGrossPln = calcGrossPln(prod.priceNetPln, prod.vatRate);
  prod.updatedAt = Date.now();
  prod.pendingSync = true;

  appendAudit(
    cur,
    "catalog",
    `Edycja produktu ${prod.code}`,
    `${prod.title} · ${prod.priceNetPln.toFixed(2)} zł netto (${prod.priceGrossPln.toFixed(2)} zł brutto)`,
    { kind: "product", before },
  );
  saveImpulsState(cur);
  return { ok: true, product: prod };
}

/** Dodaj lub zaktualizuj klienta w 7-etapowym CRM ImPULS. */
export function upsertImpulsClient(input: {
  id?: string;
  companyOrName: string;
  contactPerson?: string;
  email?: string;
  phone?: string;
  nip?: string;
  customerMode?: "B2B_KSEF" | "B2C";
  stage?: ImpulsCrmStage;
  interestedCode?: string;
  dealValueNetPln?: number;
  source?: string;
  nextFollowUpAt?: number;
  note?: string;
}): { ok: boolean; client?: ImpulsClient; nipCheck?: { valid: boolean; normalized: string; reason: string }; error?: string } {
  const name = String(input.companyOrName || "").trim();
  if (!name) return { ok: false, error: "Podaj nazwę firmy lub imię i nazwisko klienta." };
  const nipRaw = String(input.nip || "").trim();
  const nipCheck = nipRaw ? validatePolishNip(nipRaw) : undefined;
  const mode: "B2B_KSEF" | "B2C" = input.customerMode || (nipRaw ? "B2B_KSEF" : "B2C");
  const cur = cloneState(loadImpulsState());

  let existing = input.id
    ? cur.clients.find((c) => c.id === input.id)
    : cur.clients.find((c) => c.companyOrName.toLowerCase() === name.toLowerCase() || (input.email && c.email && c.email.toLowerCase() === input.email.toLowerCase()));

  const stage: ImpulsCrmStage = input.stage && IMPULS_CRM_STAGES.some((s) => s.id === input.stage)
    ? input.stage
    : (existing ? existing.stage : "new_brief");

  const interestedCode = String(input.interestedCode || existing?.interestedCode || "IP/01").toUpperCase();
  const matchedProd = cur.products.find((p) => p.code.toUpperCase() === interestedCode);
  const val = Number.isFinite(Number(input.dealValueNetPln))
    ? roundPln(Number(input.dealValueNetPln))
    : (existing?.dealValueNetPln ?? (matchedProd ? matchedProd.priceNetPln : 390));

  if (existing) {
    const before = { ...existing };
    existing.companyOrName = name;
    if (input.contactPerson !== undefined) existing.contactPerson = String(input.contactPerson).trim();
    if (input.email !== undefined) existing.email = String(input.email).trim();
    if (input.phone !== undefined) existing.phone = String(input.phone).trim();
    if (input.nip !== undefined) existing.nip = nipCheck ? nipCheck.normalized : "";
    existing.customerMode = mode;
    existing.stage = stage;
    existing.interestedCode = interestedCode;
    existing.dealValueNetPln = val;
    if (input.source !== undefined) existing.source = String(input.source).trim();
    if (input.nextFollowUpAt !== undefined) existing.nextFollowUpAt = input.nextFollowUpAt;
    if (input.note !== undefined) existing.note = String(input.note).trim();
    existing.updatedAt = Date.now();
    appendAudit(cur, "crm", `Aktualizacja klienta ${existing.companyOrName}`, `Etap: ${stage} · ${existing.interestedCode} · ${existing.dealValueNetPln} zł netto`, { kind: "client", before });
  } else {
    existing = {
      id: uid(),
      companyOrName: name,
      contactPerson: String(input.contactPerson || "").trim(),
      email: String(input.email || "").trim(),
      phone: String(input.phone || "").trim(),
      nip: nipCheck ? nipCheck.normalized : "",
      customerMode: mode,
      stage,
      interestedCode,
      dealValueNetPln: val,
      source: String(input.source || "ImPULS Brief / CRM").trim(),
      nextFollowUpAt: input.nextFollowUpAt,
      note: String(input.note || "").trim(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    cur.clients.unshift(existing);
    appendAudit(cur, "crm", `Nowy klient ${existing.companyOrName}`, `Etap: ${stage} · ${existing.interestedCode} · ${existing.dealValueNetPln} zł netto`);
  }

  saveImpulsState(cur);
  return { ok: true, client: existing, nipCheck };
}

export function moveImpulsClientStage(id: string, stage: ImpulsCrmStage): { ok: boolean; client?: ImpulsClient; error?: string } {
  if (!IMPULS_CRM_STAGES.some((s) => s.id === stage)) {
    return { ok: false, error: `Nieznany etap CRM: ${stage}` };
  }
  const cur = cloneState(loadImpulsState());
  const c = cur.clients.find((x) => x.id === id || x.companyOrName.toLowerCase() === id.toLowerCase());
  if (!c) return { ok: false, error: `Nie znaleziono klienta „${id}”.` };
  const before = { ...c };
  c.stage = stage;
  c.updatedAt = Date.now();
  appendAudit(cur, "crm", `Zmiana etapu CRM: ${c.companyOrName}`, `${before.stage} → ${stage}`, { kind: "client", before });
  saveImpulsState(cur);
  return { ok: true, client: c };
}

/** Dwukierunkowa synchronizacja klientów ImPULS CRM z główną bazą leadów JARVIS (`store.data.leads`). */
export function syncImpulsCrmWithJarvis(): { pushedToJarvis: number; pulledToImpuls: number; totalImpulsClients: number } {
  const cur = cloneState(loadImpulsState());
  let pushedToJarvis = 0;
  let pulledToImpuls = 0;

  const mapToJarvisStatus = (st: ImpulsCrmStage): "new" | "contacted" | "offer" | "won" | "lost" => {
    if (st === "new_brief" || st === "qualification") return "new";
    if (st === "offer_sent" || st === "awaiting_payment") return "offer";
    if (st === "fulfillment" || st === "won_upsell") return "won";
    return "lost";
  };

  store.setData((d) => {
    const leads = d.leads || [];
    for (const c of cur.clients) {
      const lead = leads.find(
        (l) =>
          (c.linkedLeadId && l.id === c.linkedLeadId) ||
          l.company.toLowerCase() === c.companyOrName.toLowerCase() ||
          (c.email && l.email && l.email.toLowerCase() === c.email.toLowerCase()),
      );
      if (!lead) {
        const newLeadId = uid();
        c.linkedLeadId = newLeadId;
        leads.unshift({
          id: newLeadId,
          company: c.companyOrName,
          email: c.email || undefined,
          contact: c.phone || c.email || undefined,
          niche: `ImPULS ${c.interestedCode}`,
          note: c.note || `Klient ImPULS (${c.customerMode})`,
          value: c.dealValueNetPln,
          status: mapToJarvisStatus(c.stage),
          nextFollowUpAt: c.nextFollowUpAt,
          createdAt: c.createdAt,
          updatedAt: Date.now(),
        });
        pushedToJarvis += 1;
      } else {
        c.linkedLeadId = lead.id;
        lead.status = mapToJarvisStatus(c.stage);
        lead.value = c.dealValueNetPln;
        if (c.nextFollowUpAt) lead.nextFollowUpAt = c.nextFollowUpAt;
        lead.updatedAt = Date.now();
      }
    }
    // Pobierz do ImPULS leady oznaczone niszą ImPULS z głównego CRM JARVIS-a
    for (const l of leads) {
      if (!/(?:impuls|dotacj|horeca|cyfryzacj|kfs|ip\/)/i.test(`${l.niche || ""} ${l.note || ""}`)) continue;
      const already = cur.clients.some((c) => c.linkedLeadId === l.id || c.companyOrName.toLowerCase() === l.company.toLowerCase());
      if (already) continue;
      cur.clients.push({
        id: uid(),
        companyOrName: l.company,
        contactPerson: "",
        email: l.email || "",
        phone: l.contact || "",
        customerMode: "B2B_KSEF",
        stage: l.status === "won" ? "won_upsell" : l.status === "offer" ? "offer_sent" : "new_brief",
        interestedCode: "IP/01",
        dealValueNetPln: Number(l.value) || 390,
        source: "JARVIS Sales CRM",
        nextFollowUpAt: l.nextFollowUpAt,
        note: l.note || "",
        linkedLeadId: l.id,
        createdAt: l.createdAt || Date.now(),
        updatedAt: Date.now(),
      });
      pulledToImpuls += 1;
    }
    d.leads = leads;
  });

  appendAudit(cur, "crm", "Synchronizacja CRM ImPULS ↔ JARVIS", `Do JARVIS: +${pushedToJarvis}, z JARVIS: +${pulledToImpuls}`);
  saveImpulsState(cur);
  return { pushedToJarvis, pulledToImpuls, totalImpulsClients: cur.clients.length };
}

function generateAccessKey(): string {
  const part1 = uid().replace(/[^a-zA-Z0-9]/g, "").slice(0, 10).toUpperCase();
  const part2 = Math.random().toString(36).slice(2, 10).toUpperCase();
  return `IMP-${part1}${part2}`;
}

export function createImpulsOrder(input: {
  orderNumber?: string;
  buyerName: string;
  buyerEmail: string;
  nip?: string;
  productCodes: string[];
  paymentMethod?: ImpulsOrder["paymentMethod"];
  paymentStatus?: ImpulsPaymentStatus;
}): { ok: boolean; order?: ImpulsOrder; accessUrl?: string; error?: string } {
  const buyerName = String(input.buyerName || "").trim();
  const buyerEmail = String(input.buyerEmail || "").trim();
  if (!buyerName || !buyerEmail) {
    return { ok: false, error: "Podaj nazwę/imię nabywcy oraz adres e-mail." };
  }
  const codes = (input.productCodes || []).map((c) => String(c).toUpperCase().trim()).filter(Boolean);
  if (!codes.length) return { ok: false, error: "Wybierz co najmniej jeden kod produktu (np. IP/01)." };

  const cur = cloneState(loadImpulsState());
  let net = 0;
  for (const code of codes) {
    const prod = cur.products.find((p) => p.code.toUpperCase() === code || p.slug.toLowerCase() === code.toLowerCase());
    if (prod) net += prod.priceNetPln;
  }
  if (net <= 0) net = 129;
  const gross = calcGrossPln(net, 23);
  const year = new Date().getFullYear();
  const seq = String(cur.orders.length + 1).padStart(4, "0");
  const orderNumber = String(input.orderNumber || `IMP-${year}-${seq}`).toUpperCase().trim();
  const accessKey = generateAccessKey();
  const nipClean = input.nip ? validatePolishNip(input.nip).normalized : "";
  const mode: "B2B_KSEF" | "B2C" = nipClean ? "B2B_KSEF" : "B2C";
  const pStatus: ImpulsPaymentStatus = input.paymentStatus || "pending_transfer";

  const order: ImpulsOrder = {
    id: uid(),
    orderNumber,
    accessKey,
    buyerName,
    buyerEmail,
    nip: nipClean || undefined,
    customerMode: mode,
    productCodes: codes,
    amountNetPln: roundPln(net),
    amountGrossPln: gross,
    paymentMethod: input.paymentMethod || "przelew_tradycyjny",
    paymentStatus: pStatus,
    ksefStatus: mode === "B2B_KSEF" ? "do_wystawienia" : "nie_wymaga",
    createdAt: Date.now(),
    ...(pStatus === "paid" ? { paidAt: Date.now() } : {}),
  };

  cur.orders.unshift(order);
  appendAudit(cur, "orders", `Nowe zamówienie ${order.orderNumber}`, `${order.buyerName} (${codes.join(", ")}) · ${order.amountGrossPln.toFixed(2)} zł brutto · ${order.paymentStatus}`);
  saveImpulsState(cur);
  return {
    ok: true,
    order,
    accessUrl: `${cur.baseUrl}/zamowienie/${encodeURIComponent(order.orderNumber)}?access=${encodeURIComponent(order.accessKey)}`,
  };
}

export function setImpulsOrderPaymentStatus(
  orderNumberOrId: string,
  paymentStatus: ImpulsPaymentStatus,
  invoiceNumber?: string,
): { ok: boolean; order?: ImpulsOrder; accessUrl?: string; error?: string } {
  const key = String(orderNumberOrId || "").trim().toUpperCase();
  const cur = cloneState(loadImpulsState());
  const order = cur.orders.find((o) => o.orderNumber.toUpperCase() === key || o.id.toUpperCase() === key);
  if (!order) return { ok: false, error: `Nie znaleziono zamówienia „${orderNumberOrId}”.` };
  const before = { ...order };
  order.paymentStatus = paymentStatus;
  if (paymentStatus === "paid" && !order.paidAt) order.paidAt = Date.now();
  if (invoiceNumber !== undefined && invoiceNumber.trim()) order.invoiceNumber = invoiceNumber.trim();
  if (paymentStatus === "paid" && order.customerMode === "B2B_KSEF" && order.ksefStatus === "do_wystawienia") {
    order.ksefStatus = "wyslano_ksef";
  }
  appendAudit(cur, "orders", `Zmiana płatności ${order.orderNumber}`, `${before.paymentStatus} → ${paymentStatus}`, { kind: "order", before });
  saveImpulsState(cur);
  return {
    ok: true,
    order,
    accessUrl: `${cur.baseUrl}/zamowienie/${encodeURIComponent(order.orderNumber)}?access=${encodeURIComponent(order.accessKey)}`,
  };
}

/**
 * Kontrola AdBot 4.0 z TWARDĄ ochroną polityki PAUSED / LOCAL_ONLY.
 * Przełączenie kampanii na ACTIVE_LIVE jest zablokowane, dopóki właściciel jawnie nie zatwierdzi odblokowania.
 */
export function controlImpulsAdbot(params: {
  action: "list" | "update" | "create" | "set_status" | "approve_live_unlock" | "lock_paused_policy";
  campaignId?: string;
  name?: string;
  platform?: ImpulsAdCampaign["platform"];
  targetCode?: string;
  headline?: string;
  primaryText?: string;
  dailyBudgetPln?: number;
  keywords?: string[];
  status?: ImpulsAdStatus;
  confirmOwnerLiveUnlock?: boolean;
}): { ok: boolean; policyLocked: boolean; campaigns: ImpulsAdCampaign[]; message: string; warnings?: string[] } {
  const cur = cloneState(loadImpulsState());

  if (params.action === "lock_paused_policy") {
    cur.adbotLiveUnlockApprovedByOwner = false;
    cur.adbotPolicy = "PAUSED_LOCAL_ONLY";
    for (const c of cur.campaigns) {
      if (c.status === "ACTIVE_LIVE") c.status = "PAUSED";
    }
    appendAudit(cur, "adbot", "Przywrócono blokadę PAUSED / LOCAL_ONLY", "Wszystkie kampanie wstrzymane lokalnie.");
    saveImpulsState(cur);
    return {
      ok: true,
      policyLocked: true,
      campaigns: cur.campaigns,
      message: "Polityka AdBot 4.0 PAUSED / LOCAL_ONLY aktywna. Wszystkie kampanie są wstrzymane.",
    };
  }

  if (params.action === "approve_live_unlock") {
    if (!params.confirmOwnerLiveUnlock) {
      return {
        ok: false,
        policyLocked: true,
        campaigns: cur.campaigns,
        message: "Odmowa: zdjęcie blokady PAUSED / LOCAL_ONLY wymaga jawnego potwierdzenia confirmOwnerLiveUnlock=true przez właściciela.",
      };
    }
    cur.adbotLiveUnlockApprovedByOwner = true;
    appendAudit(cur, "adbot", "Odblokowano przełącznik kampanii przez właściciela", "Uwaga: budżet reklamowy nadal wymaga ręcznej aktywacji wybranej kampanii.");
    saveImpulsState(cur);
    return {
      ok: true,
      policyLocked: false,
      campaigns: cur.campaigns,
      message: "Właściciel odblokował możliwość zmiany statusu kampanii (domyślnie nadal PAUSED do momentu ręcznego startu).",
    };
  }

  if (params.action === "list") {
    return {
      ok: true,
      policyLocked: !cur.adbotLiveUnlockApprovedByOwner,
      campaigns: cur.campaigns,
      message: `AdBot 4.0 (${cur.adbotLiveUnlockApprovedByOwner ? "ODBLOKOWANY PRZEZ WŁAŚCICIELA" : "PAUSED / LOCAL_ONLY"}): ${cur.campaigns.length} kampanii.`,
    };
  }

  if (params.action === "set_status") {
    const camp = cur.campaigns.find((c) => c.id === params.campaignId);
    if (!camp) {
      return { ok: false, policyLocked: !cur.adbotLiveUnlockApprovedByOwner, campaigns: cur.campaigns, message: `Nie znaleziono kampanii „${params.campaignId}”.` };
    }
    const nextStatus: ImpulsAdStatus = params.status || "PAUSED";
    if (nextStatus === "ACTIVE_LIVE" && !cur.adbotLiveUnlockApprovedByOwner) {
      return {
        ok: false,
        policyLocked: true,
        campaigns: cur.campaigns,
        message: "BLOKADA BEZPIECZEŃSTWA AdBot 4.0: polityka PAUSED / LOCAL_ONLY zabrania uruchomienia kampanii ACTIVE_LIVE bez jawnej zgody właściciela.",
      };
    }
    const before = { ...camp };
    camp.status = nextStatus;
    camp.updatedAt = Date.now();
    appendAudit(cur, "adbot", `Zmiana statusu kampanii ${camp.name}`, `${before.status} → ${nextStatus}`, { kind: "campaign", before });
    saveImpulsState(cur);
    return {
      ok: true,
      policyLocked: !cur.adbotLiveUnlockApprovedByOwner,
      campaigns: cur.campaigns,
      message: `Status kampanii „${camp.name}” ustawiony na ${nextStatus}.`,
    };
  }

  // create | update (zawsze w bezpiecznym statusie PAUSED/LOCAL_DRAFT!)
  const headline = String(params.headline || "").trim();
  const primaryText = String(params.primaryText || "").trim();
  const compliance = validateAdCompliance(`${headline} ${primaryText}`);

  if (params.action === "create") {
    const name = String(params.name || "Nowa kampania ImPULS 2027").trim();
    const camp: ImpulsAdCampaign = {
      id: `ad-${uid()}`,
      name,
      platform: params.platform || "Google Ads",
      targetCode: String(params.targetCode || "IP/01").toUpperCase(),
      status: "PAUSED",
      policyMode: "LOCAL_ONLY",
      dailyBudgetPln: Math.max(10, Math.min(2000, Number(params.dailyBudgetPln) || 50)),
      headline: headline || "Narzędzia finansowe i biznesplany ImPULS 2027",
      primaryText: primaryText || "Otwarte arkusze XLSX bez makr VBA i dokumentacja MŚP/HoReCa. Edycja MASTER v2.1.",
      keywords: Array.isArray(params.keywords) && params.keywords.length ? params.keywords : ["biznesplan 2027", "impuls akademia"],
      targetCpaPln: 65,
      complianceWarning: compliance.warnings[0],
      updatedAt: Date.now(),
    };
    cur.campaigns.unshift(camp);
    appendAudit(cur, "adbot", `Nowy szkic kampanii ${camp.name}`, `Status: PAUSED / LOCAL_ONLY · budżet ${camp.dailyBudgetPln} zł/dzień`);
    saveImpulsState(cur);
    return {
      ok: true,
      policyLocked: !cur.adbotLiveUnlockApprovedByOwner,
      campaigns: cur.campaigns,
      warnings: compliance.warnings,
      message: `Utworzono lokalny szkic kampanii „${camp.name}” w statusie PAUSED (LOCAL_ONLY).`,
    };
  }

  // update
  const target = cur.campaigns.find((c) => c.id === params.campaignId) || cur.campaigns[0];
  if (!target) {
    return { ok: false, policyLocked: !cur.adbotLiveUnlockApprovedByOwner, campaigns: cur.campaigns, message: "Brak kampanii do aktualizacji." };
  }
  const before = { ...target };
  if (params.name) target.name = String(params.name).trim();
  if (params.platform) target.platform = params.platform;
  if (params.targetCode) target.targetCode = String(params.targetCode).toUpperCase();
  if (headline) target.headline = headline;
  if (primaryText) target.primaryText = primaryText;
  if (Number.isFinite(Number(params.dailyBudgetPln))) target.dailyBudgetPln = Math.max(10, Math.min(5000, Number(params.dailyBudgetPln)));
  if (Array.isArray(params.keywords)) target.keywords = params.keywords.map((k) => String(k).trim()).filter(Boolean);
  const fullCompliance = validateAdCompliance(`${target.headline} ${target.primaryText}`);
  target.complianceWarning = fullCompliance.warnings[0];
  target.updatedAt = Date.now();
  appendAudit(cur, "adbot", `Edycja kreacji ${target.name}`, `Budżet ${target.dailyBudgetPln} zł/dzień · polityka PAUSED / LOCAL_ONLY`, { kind: "campaign", before });
  saveImpulsState(cur);
  return {
    ok: true,
    policyLocked: !cur.adbotLiveUnlockApprovedByOwner,
    campaigns: cur.campaigns,
    warnings: fullCompliance.warnings,
    message: `Zaktualizowano lokalnie kampanię „${target.name}” (nadal PAUSED / LOCAL_ONLY).`,
  };
}

/** Zbuduj link UTM + kod QR (DataURL PNG) + gotową wiadomość polecającą dla strony lub produktu ImPULS. */
export async function buildImpulsSharePackage(params: {
  target: string; // "home" | "zamowienie" | "baza-wiedzy" | "sample-cashflow" | "sample-msp" | code "IP/01" | slug
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  channel?: "email" | "sms" | "linkedin" | "whatsapp";
  includeQr?: boolean;
}): Promise<{
  ok: boolean;
  url: string;
  title: string;
  messageText: string;
  qrDataUrl?: string;
}> {
  const s = loadImpulsState();
  const base = s.baseUrl.replace(/\/+$/, "");
  const raw = String(params.target || "home").trim();
  const low = raw.toLowerCase();

  let pathRel = "/";
  let title = "ImPULS Finanse | Akademia — Gotowe narzędzia, dokumenty i kalkulatory dla firm (Edycja 2027)";
  let priceNote = "";

  if (low === "home" || low === "/" || low === "strona") {
    pathRel = "/";
  } else if (low === "zamowienie" || low === "order") {
    pathRel = "/zamowienie";
    title = "Odbierz lub odzyskaj dostęp do zamówienia ImPULS Akademia";
  } else if (low === "baza-wiedzy" || low === "baza") {
    pathRel = "/baza-wiedzy";
    title = "Baza Wiedzy 2027 ImPULS Finanse | Akademia";
  } else if (low === "sample-cashflow" || low === "ip/00") {
    pathRel = "/api/samples/impuls-ip00-test-plynnosci-i-deminimis-2027.xlsx";
    title = "Bezpłatna próbka IP/00: Test Płynności i Limitu De Minimis 2027 (XLSX)";
  } else if (low === "sample-msp") {
    pathRel = "/api/samples/impuls-pakiet-startowy-msp-2027.pdf";
    title = "Bezpłatny Przewodnik Startowy MŚP 2027 (PDF)";
  } else {
    const prod = s.products.find((p) => p.code.toLowerCase() === low || p.slug.toLowerCase() === low);
    if (prod) {
      pathRel = `/materialy/${prod.slug}`;
      title = `${prod.code} — ${prod.title}`;
      priceNote = ` (${prod.priceNetPln.toFixed(0)} zł netto / ${prod.priceGrossPln.toFixed(2)} zł brutto)`;
    } else if (raw.startsWith("/")) {
      pathRel = raw;
    }
  }

  const u = new URL(`${base}${pathRel}`);
  if (params.utmSource) u.searchParams.set("utm_source", params.utmSource.trim());
  if (params.utmMedium) u.searchParams.set("utm_medium", params.utmMedium.trim());
  if (params.utmCampaign) u.searchParams.set("utm_campaign", params.utmCampaign.trim());
  const finalUrl = u.toString();

  const ch = params.channel || "email";
  let messageText = "";
  if (ch === "sms" || ch === "whatsapp") {
    messageText = `Cześć! Przesyłam link do materiału ImPULS Finanse | Akademia: ${title}${priceNote} → ${finalUrl}`;
  } else if (ch === "linkedin") {
    messageText = `Edycja 2027 (MASTER v2.1) gotowa: ${title}${priceNote}.\nOtwarte arkusze .xlsx bez makr VBA, wydruk A4 i pełna ścieżka KSeF B2B/B2C:\n${finalUrl}`;
  } else {
    messageText = `Dzień dobry,\n\nprzesyłam bezpośredni link do narzędzia z naszej pracowni ImPULS Finanse | Akademia:\n• ${title}${priceNote}\n• Link: ${finalUrl}\n\nW razie pytań o dobór pakietu lub audyt 48h (IP/08), jestem do dyspozycji (${s.contactEmail}, ${s.contactPhone}).`;
  }

  let qrDataUrl: string | undefined;
  if (params.includeQr !== false) {
    try {
      qrDataUrl = await QRCode.toDataURL(finalUrl, { width: 240, margin: 2, color: { dark: "#0f2332", light: "#ffffff" } });
    } catch {
      /* opcjonalny QR */
    }
  }

  const next = cloneState(s);
  appendAudit(next, "share", "Wygenerowano pakiet udostępniania", `${title} → ${finalUrl}`);
  saveImpulsState(next);

  return { ok: true, url: finalUrl, title, messageText, qrDataUrl };
}

/** Cofnij ostatnią odwracalną zmianę w katalogu / CRM / zamówieniach / kampaniach ImPULS. */
export function rollbackLastImpulsChange(): { ok: boolean; message: string } {
  const cur = cloneState(loadImpulsState());
  const entry = cur.auditTrail.find((e) => Boolean(e.snapshotBefore));
  if (!entry || !entry.snapshotBefore) {
    return { ok: false, message: "Brak odwracalnej operacji w dzienniku zmian ImPULS." };
  }
  try {
    const snap = JSON.parse(entry.snapshotBefore) as { kind: string; before: any };
    if (snap.kind === "product" && snap.before?.code) {
      const idx = cur.products.findIndex((p) => p.code === snap.before.code);
      if (idx >= 0) cur.products[idx] = snap.before;
    } else if (snap.kind === "client" && snap.before?.id) {
      const idx = cur.clients.findIndex((c) => c.id === snap.before.id);
      if (idx >= 0) cur.clients[idx] = snap.before;
    } else if (snap.kind === "order" && snap.before?.id) {
      const idx = cur.orders.findIndex((o) => o.id === snap.before.id);
      if (idx >= 0) cur.orders[idx] = snap.before;
    } else if (snap.kind === "campaign" && snap.before?.id) {
      const idx = cur.campaigns.findIndex((c) => c.id === snap.before.id);
      if (idx >= 0) cur.campaigns[idx] = snap.before;
    }
    entry.snapshotBefore = undefined;
    appendAudit(cur, "settings", "Cofnięcie ostatniej zmiany (Rollback)", `Przywrócono stan sprzed: ${entry.action}`);
    saveImpulsState(cur);
    return { ok: true, message: `Cofnięto operację: ${entry.action}.` };
  } catch {
    return { ok: false, message: "Nie udało się odtworzyć migawki sprzed zmiany." };
  }
}

export interface ImpulsGuardianReport {
  ok: boolean;
  checkedAt: number;
  alerts: string[];
  tasksCreated: number;
  audit: ImpulsLiveAuditSnapshot | null;
  summary: string;
}

/**
 * Autonomiczny patrol ImPULS wykonywany przez JARVIS-a (na żądanie lub cyklicznie w tle):
 * sprawdza żywe API/TLS/14 produktów, płatności zaległe > 48h, follow-upy CRM i blokadę AdBot PAUSED/LOCAL_ONLY.
 */
export async function runImpulsGuardianPatrol(opts: { createTasks?: boolean; checkAllProducts?: boolean } = {}): Promise<ImpulsGuardianReport> {
  const cur = cloneState(loadImpulsState());
  const d = desktop();
  let liveAudit: ImpulsLiveAuditSnapshot | null = cur.lastAudit;

  if (d?.impulsAudit) {
    const res = await d.impulsAudit({ baseUrl: cur.baseUrl, checkAllProducts: opts.checkAllProducts !== false }).catch((err) => ({
      ok: false,
      status: "FAILED",
      checkedAt: Date.now(),
      origin: cur.baseUrl,
      health: { httpStatus: 0, latencyMs: 0, status: "error", db: "unknown", dbLatencyMs: null, storage: "unknown", stripeOnlineReady: false, error: String(err) },
      tls: { ok: false, authorized: false, daysRemaining: null },
      routesTotal: 0,
      routesOk: 0,
      failedRoutes: [],
    }));
    liveAudit = res;
    cur.lastAudit = res;
  }

  const alerts: string[] = [];
  if (liveAudit) {
    if (!liveAudit.ok) {
      alerts.push(`UWAGA: Problem na produkcji ${liveAudit.origin} — status ${liveAudit.status} (DB: ${liveAudit.health.db}, trasy ${liveAudit.routesOk}/${liveAudit.routesTotal}).`);
    }
    if (liveAudit.tls.daysRemaining !== null && liveAudit.tls.daysRemaining < 14) {
      alerts.push(`Certyfikat TLS wygasa za ${liveAudit.tls.daysRemaining} dni (${liveAudit.tls.validTo || ""}).`);
    }
    if (!liveAudit.health.stripeOnlineReady) {
      alerts.push("Stripe Live nie jest jeszcze aktywny (stripeOnlineReady=false) — zamówienia online wymagają przelewu lub konfiguracji Stripe.");
    }
    if (liveAudit.failedRoutes.length) {
      alerts.push(`Błędy tras/próbek (${liveAudit.failedRoutes.length}): ${liveAudit.failedRoutes.slice(0, 4).map((r) => `${r.path}[${r.status}]`).join(", ")}.`);
    }
  } else {
    alerts.push("Brak mostka desktopowego do odpytywania produkcji HTTP/TLS.");
  }

  const now = Date.now();
  const overdueOrders = cur.orders.filter(
    (o) => (o.paymentStatus === "pending_transfer" || o.paymentStatus === "pending_online") && now - o.createdAt > 48 * 3600_000,
  );
  if (overdueOrders.length) {
    alerts.push(`Zamówienia nieopłacone > 48h (${overdueOrders.length}): ${overdueOrders.map((o) => o.orderNumber).join(", ")}.`);
  }

  const dueFollowups = cur.clients.filter(
    (c) => c.stage !== "archived" && c.stage !== "won_upsell" && c.nextFollowUpAt && c.nextFollowUpAt <= now,
  );
  if (dueFollowups.length) {
    alerts.push(`Zaległe kontakty CRM (${dueFollowups.length}): ${dueFollowups.map((c) => c.companyOrName).slice(0, 4).join(", ")}.`);
  }

  const liveAds = cur.campaigns.filter((c) => c.status === "ACTIVE_LIVE");
  if (liveAds.length && !cur.adbotLiveUnlockApprovedByOwner) {
    for (const c of liveAds) c.status = "PAUSED";
    alerts.push("Strażnik AdBot 4.0 zatrzymał niezatwierdzoną kampanię i przywrócił blokadę PAUSED / LOCAL_ONLY.");
  }

  const pendingSyncCount = cur.products.filter((p) => p.pendingSync).length;
  if (pendingSyncCount) {
    alerts.push(`${pendingSyncCount} zmodyfikowanych rekordów katalogu oczekuje na wypchnięcie do /admin lub eksport do repozytorium.`);
  }

  let tasksCreated = 0;
  if (opts.createTasks && alerts.length) {
    store.setData((sd) => {
      const existingTitles = new Set((sd.tasks || []).filter((t) => !t.done).map((t) => t.title));
      for (const o of overdueOrders) {
        const title = `[ImPULS] Przypomnieć o płatności ${o.orderNumber} (${o.buyerName})`;
        if (!existingTitles.has(title)) {
          sd.tasks.unshift({ id: uid(), title, done: false, priority: true, category: "ImPULS", createdAt: now });
          tasksCreated += 1;
        }
      }
      for (const c of dueFollowups) {
        const title = `[ImPULS CRM] Follow-up: ${c.companyOrName} (${c.interestedCode})`;
        if (!existingTitles.has(title)) {
          sd.tasks.unshift({ id: uid(), title, done: false, priority: true, category: "ImPULS", createdAt: now });
          tasksCreated += 1;
        }
      }
    });
  }

  const summary = liveAudit
    ? `Patrol ImPULS (${liveAudit.origin}): ${liveAudit.ok ? "ONLINE 100%" : liveAudit.status} · DB ${liveAudit.health.db} (${liveAudit.health.latencyMs} ms) · trasy ${liveAudit.routesOk}/${liveAudit.routesTotal} · TLS ${liveAudit.tls.daysRemaining ?? "?"} dni · AdBot PAUSED/LOCAL_ONLY · alerty: ${alerts.length}.`
    : `Patrol lokalny ImPULS: produkty ${cur.products.length}, klienci ${cur.clients.length}, zamówienia ${cur.orders.length}, alerty: ${alerts.length}.`;

  cur.lastGuardianAt = now;
  cur.lastGuardianSummary = summary;
  appendAudit(cur, "guardian", "Patrol autonomiczny JARVIS", summary);
  saveImpulsState(cur);

  return { ok: liveAudit ? liveAudit.ok : true, checkedAt: now, alerts, tasksCreated, audit: liveAudit, summary };
}

export function buildImpulsManifestExport(): string {
  const s = loadImpulsState();
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      source: "JARVIS ImPULS Command Center",
      repo: IMPULS_REPO_SLUG,
      branch: IMPULS_REPO_BRANCH,
      baseUrl: s.baseUrl,
      adbotPolicy: "PAUSED / LOCAL_ONLY",
      products: s.products,
      campaigns: s.campaigns.map((c) => ({ ...c, status: "PAUSED", policyMode: "LOCAL_ONLY" })),
      clientsCount: s.clients.length,
      ordersCount: s.orders.length,
    },
    null,
    2,
  );
}
