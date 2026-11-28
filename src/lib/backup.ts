import { store } from "./store";
import { encryptText, decryptText } from "./cipher";
import { loadChats, saveChats, type ChatSession } from "./chats";
import { loadLifeCompass, saveLifeCompass, sanitizeLifeCompass } from "./lifeCompass";
import { hasBlob } from "./secretsVault";
import { requestPrompt } from "./promptDialog";
import type { AppData, Settings } from "../types";

// Eksport/import danych (kopia zapasowa). Trzy poziomy:
//  1) exportData — same dane (bez kluczy), bezpieczny do dzielenia;
//  2) exportFull — dane + ustawienia z kluczami (jawny JSON, wrażliwy);
//  3) exportFullEncrypted — pełna kopia zaszyfrowana AES-256-GCM hasłem —
//     bezpieczna nawet, gdy plik wpadnie w niepowołane ręce.
export const COLLECTIONS: (keyof AppData)[] = [
  "tasks", "notes", "reminders", "shopping", "calendar",
  "memory", "scenes", "projects", "projectFiles", "tally", "journal", "leads", "flashcards",
  "bargainWatch", "sentMail", "contentPosts",
  // Ciężkie kolekcje twórcze — też trafiają do kopii, by NIC nie zginęło (strony i obrazy):
  "siteProjects", "imageHistory",
  // 💰 Finanse — projekty/zlecenia muszą przeżyć eksport/import (inaczej znika cała kasa):
  "financeProjects",
  // Kampanie, wykluczenia leadów, dziennik predykcji oraz pamięć snu (open_loops / user_lessons):
  "campaigns", "suppressedLeads", "predictionLedger", "open_loops", "user_lessons",
];

// Bezpieczne ustawienia biznesowe — bez sekretów (kluczy, haseł SMTP, tokenów, endpointów).
// Przeżywają migrację urządzenia razem ze zwykłą kopią, żeby marka i podpisy nie ginęły.
const SAFE_SETTING_KEYS = ["signatures", "emailSignature", "brandKit"] as const;

/** Czyste: wybierz wyłącznie bezpieczne ustawienia biznesowe (marka + podpisy). */
export function pickSafeSettings(s: Settings): Partial<Settings> {
  const src = s as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of SAFE_SETTING_KEYS) if (src[k] !== undefined) out[k] = src[k];
  return out as Partial<Settings>;
}

/** Czyste: z importu weź tylko bezpieczne klucze (anty-injection — sekrety odrzucone). */
export function sanitizeSafeSettings(raw: unknown): Partial<Settings> {
  if (!raw || typeof raw !== "object") return {};
  const src = raw as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of SAFE_SETTING_KEYS) if (src[k] !== undefined) out[k] = src[k];
  return out as Partial<Settings>;
}

/** Zwykła kopia (bez sekretów): dane + wersjonowana sekcja bezpiecznych ustawień + Kompas Życia. */
export function buildNormalPayload(): Record<string, unknown> {
  return {
    app: "jarvis",
    version: 1,
    exportedAt: Date.now(),
    data: dataDump(),
    lifeCompass: loadLifeCompass(),
    safeSettings: pickSafeSettings(store.settings),
    safeSettingsVersion: 1,
  };
}

export function exportData(): void {
  // Tylko realne dane użytkownika (bez kluczy, bez audytu) — bezpieczny do dzielenia.
  // Dokładamy wersjonowaną sekcja bezpiecznych ustawień (marka + podpisy), bez sekretów.
  download(buildNormalPayload(), `jarvis-backup-${new Date().toISOString().slice(0, 10)}.json`);
}

// Pola, które przekierowują ruch/pocztę lub uruchamiają zewnętrzne procesy MCP — wstrzyknięte
// ze spreparowanej kopii mogłyby po cichu wyprowadzić klucze/maile lub podpiąć wrogi serwer. Wymagają potwierdzenia.
const ENDPOINT_KEYS = [
  "proxyUrl", "syncUrl", "salesOsUrl", "smtpHost", "homeAssistantUrl", "ollamaUrl", "sdUrl", "n8nUrl",
  "modalUrl", "modalVoiceUrl", "siteOsUrl", "memoryServiceUrl", "mcpServers", "mcpAllowlist",
] as const;

/**
 * Odsiej importowane ustawienia: tylko znane klucze o pasującym typie; zmianę
 * adresów-endpointów dopuść jedynie po jawnym potwierdzeniu. Czysta, testowalna.
 */
export function sanitizeImportedSettings(
  raw: unknown,
  current: Settings,
  confirmEndpoints: (keys: string[]) => boolean,
): Partial<Settings> {
  if (!raw || typeof raw !== "object") return {};
  const cur = current as unknown as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!(k in cur)) continue; // nieznany klucz — pomiń (anty-injection)
    const tc = typeof cur[k];
    // typ musi pasować (obiekty: object===object); null/undefined w bieżącym → akceptuj
    if (cur[k] != null && typeof v !== tc) {
      if (!(typeof v === "object" && tc === "object")) continue;
    }
    out[k] = v;
  }
  const changed = ENDPOINT_KEYS.filter(
    (k) => typeof out[k] === "string" && (out[k] as string).trim() && out[k] !== cur[k],
  );
  if (changed.length && !confirmEndpoints(changed)) {
    for (const k of changed) delete out[k]; // odrzuć podmianę adresów
  }
  return out as Partial<Settings>;
}

/** Zastosuj odczytaną kopię (dane i — przy pełnej — ustawienia). Zwraca komunikat. */
export function applyParsed(parsed: any): string {
  // Zanim nadpiszemy dane — upewnij się, że to w ogóle kopia JARVIS-a. Inaczej wybór
  // przypadkowego pliku JSON mógłby po cichu wyczyścić/uszkodzić istniejące dane.
  const looksLikeBackup =
    parsed && typeof parsed === "object" &&
    (parsed.app === "jarvis" ||
      (parsed.data && typeof parsed.data === "object") ||
      COLLECTIONS.some((c) => Array.isArray((parsed as Record<string, unknown>)[c])));
  if (!looksLikeBackup) return "❌ To nie wygląda na kopię zapasową JARVIS-a — nic nie zmieniono.";
  const d = (parsed.data ?? parsed) as Record<string, unknown>;
  store.setData((s) => {
    for (const c of COLLECTIONS) if (Array.isArray(d[c])) (s as any)[c] = d[c];
    // Obiekty specjalne (World Model, wagi ICP, Budżet Ciszy) — przywróć osobno, gdy są poprawnymi obiektami.
    if (d.world && typeof d.world === "object" && !Array.isArray(d.world)) (s as any).world = d.world;
    if (d.scoringWeights && typeof d.scoringWeights === "object" && !Array.isArray(d.scoringWeights)) (s as any).scoringWeights = d.scoringWeights;
    if (d.proactive_budget && typeof d.proactive_budget === "object" && !Array.isArray(d.proactive_budget)) (s as any).proactive_budget = d.proactive_budget;
  });
  // Historia rozmów (osobny magazyn) — przywróć, gdy kopia ją zawiera (pełna kopia).
  if (Array.isArray(parsed.chats)) saveChats(parsed.chats as ChatSession[]);
  if (parsed.lifeCompass && typeof parsed.lifeCompass === "object") {
    saveLifeCompass(sanitizeLifeCompass(parsed.lifeCompass));
  }
  if (parsed.settings && typeof parsed.settings === "object") {
    const safe = sanitizeImportedSettings(parsed.settings, store.settings, (keys) =>
      typeof window !== "undefined" &&
      window.confirm(`Kopia zmienia adresy serwerów/narzędzi: ${keys.join(", ")}.\nPrzywrócić je? To może przekierować ruch AI i pocztę na inny serwer.`),
    );
    // Jeśli kopia miała włączone secretsAtRest, ale na tym urządzeniu nie ma lokalnego blobu `jarvis.secrets.v1`,
    // wyłącz flagę przy imporcie, żeby świeżo zaimportowane klucze nie zostały wymazane z dysku i zablokowane po restarcie.
    if (safe.secretsAtRest === true && !hasBlob()) {
      safe.secretsAtRest = false;
    }
    store.setSettings(safe);
    return "✅ Przywrócono dane i ustawienia (klucze API) z kopii.";
  }
  // Zwykła kopia (bez sekretów): przywróć markę i podpisy z wersjonowanej sekcji bezpiecznej.
  if (parsed.safeSettings && typeof parsed.safeSettings === "object") {
    const safe = sanitizeSafeSettings(parsed.safeSettings);
    if (Object.keys(safe).length) {
      store.setSettings(safe);
      return "✅ Przywrócono dane, markę i podpisy z kopii.";
    }
  }
  return "✅ Dane przywrócone z kopii.";
}

export function importData(): Promise<string> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return resolve("Anulowano.");
      try {
        const text = await f.text();
        const parsed = JSON.parse(text);
        // Kopia zaszyfrowana: poproś o hasło przez modal aplikacji (działa też w Electronie, gdzie window.prompt jest zablokowany).
        if (parsed?.kind === "full-encrypted" && typeof parsed.payload === "string") {
          const pass = (await requestPrompt("Kopia jest zaszyfrowana. Podaj hasło:", {
            title: "Odszyfruj kopię zapasową SEJF",
            placeholder: "Hasło do kopii…",
            inputType: "password",
            confirmLabel: "Odszyfruj",
          })) || "";
          if (!pass) return resolve("Anulowano — nie podano hasła.");
          try {
            resolve(await unpackEncrypted(parsed.payload, pass));
          } catch {
            resolve("❌ Złe hasło albo uszkodzony plik kopii.");
          }
          return;
        }
        resolve(applyParsed(parsed));
      } catch {
        resolve("❌ Nieprawidłowy plik kopii.");
      }
    };
    input.click();
  });
}

// Klucze AppData ŚWIADOMIE pominięte w kopii (z uzasadnieniem) — pilnowane testem-manifestem.
export const BACKUP_EXCLUDED: (keyof AppData)[] = [
  "audit", // dziennik audytu — lokalny ślad działań, nie przywracamy go między urządzeniami
];
// Klucze obsługiwane specjalnie (obiekt, nie tablica) — poza pętlą COLLECTIONS.
export const BACKUP_SPECIAL: (keyof AppData)[] = ["world", "scoringWeights", "proactive_budget"];

// Zrzut danych (bez wektorów pamięci — odtworzą się po imporcie).
function dataDump(): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const c of COLLECTIONS) {
    data[c] = c === "memory"
      ? (store.data.memory || []).map(({ embedding: _embedding, ...rest }) => rest)
      : store.data[c];
  }
  // Obiekty specjalne (World Model, douczone wagi ICP, Budżet Ciszy) — dokładane do kopii.
  if (store.data.world) data.world = store.data.world;
  if (store.data.scoringWeights) data.scoringWeights = store.data.scoringWeights;
  if (store.data.proactive_budget) data.proactive_budget = store.data.proactive_budget;
  return data;
}

function download(payload: unknown, name: string): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Pełny ładunek kopii: dane + wszystkie ustawienia (w tym klucze) + historia rozmów + Kompas Życia. */
export function buildFullPayload(): Record<string, unknown> {
  return {
    app: "jarvis",
    kind: "full",
    version: 1,
    exportedAt: Date.now(),
    data: dataDump(),
    lifeCompass: loadLifeCompass(),
    settings: store.settings,
    // Historia rozmów trzymana osobno (localStorage) — w pełnej kopii też, by nie zginęła.
    chats: loadChats(),
  };
}

/**
 * PEŁNA kopia (jawna): dane + WSZYSTKIE ustawienia, łącznie z kluczami API.
 * Plik jest wrażliwy — trzymaj go w bezpiecznym miejscu.
 */
export function exportFull(): void {
  download(buildFullPayload(), `jarvis-PELNA-kopia-${new Date().toISOString().slice(0, 10)}.json`);
}

/** Zaszyfruj pełny ładunek hasłem (AES-256-GCM + PBKDF2). Czysta funkcja — testowalna. */
export async function packEncrypted(payload: unknown, pass: string): Promise<string> {
  return encryptText(JSON.stringify(payload), pass);
}

/** Odszyfruj i zastosuj kopię. Rzuca przy złym haśle (GCM weryfikuje integralność). */
export async function unpackEncrypted(cipherPayload: string, pass: string): Promise<string> {
  const json = await decryptText(cipherPayload, pass);
  return applyParsed(JSON.parse(json));
}

/**
 * PEŁNA kopia ZASZYFROWANA: wszystko jak w exportFull, ale opakowane w AES-256
 * z Twoim hasłem. Bez hasła plik jest bezużyteczny — można go trzymać w chmurze.
 */
export async function exportFullEncrypted(pass: string): Promise<string> {
  const p = (pass || "").trim();
  if (p.length < 4) return "Hasło musi mieć co najmniej 4 znaki.";
  const payload = {
    app: "jarvis",
    kind: "full-encrypted",
    version: 1,
    exportedAt: Date.now(),
    payload: await packEncrypted(buildFullPayload(), p),
  };
  download(payload, `jarvis-SEJF-${new Date().toISOString().slice(0, 10)}.json`);
  return "✅ Zaszyfrowana kopia pobrana. Zapamiętaj hasło — bez niego nie da się jej odtworzyć.";
}
