import { Capacitor } from "@capacitor/core";
import { Contacts } from "@capacitor-community/contacts";
import { call, sms } from "./deviceControl";
import { getLastReadSmsPeer } from "./liveSmsDraft";

export interface ContactCandidate {
  displayName: string;
  phones: string[];
}

export type ContactMatchResult =
  | { status: "matched"; contact: ContactCandidate; number: string }
  | { status: "ambiguous"; candidates: ContactCandidate[] }
  | { status: "not_found" }
  | { status: "permission_denied" };

const PL_DIACRITICS_MAP: Record<string, string> = {
  ą: "a",
  ć: "c",
  ę: "e",
  ł: "l",
  ń: "n",
  ó: "o",
  ś: "s",
  ź: "z",
  ż: "z",
  Ą: "a",
  Ć: "c",
  Ę: "e",
  Ł: "l",
  Ń: "n",
  Ó: "o",
  Ś: "s",
  Ź: "z",
  Ż: "z",
};

/** Pure (ES2019-safe): zamienia polskie znaki diakrytyczne na ASCII i normalizuje wielkość liter. */
export function stripPolishDiacritics(s: string): string {
  return String(s || "")
    .replace(/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g, (ch) => PL_DIACRITICS_MAP[ch] || ch)
    .toLowerCase();
}

/**
 * Pure (ES2019-safe): generuje znormalizowane rdzenie polskiego imienia/nazwy,
 * obsługując odmianę przez przypadki oraz ruchome „e” (np. Marka/Markowi ↔ Marek,
 * Pawła ↔ Paweł, Tomka ↔ Tomek, Mamy/Mamie ↔ Mama, Taty/Tacie ↔ Tata, Kasi ↔ Kasia).
 */
export function polishNameStems(rawToken: string): string[] {
  const t = stripPolishDiacritics(rawToken).replace(/[^a-z0-9]/g, "");
  if (!t) return [];
  const stems = new Set<string>([t]);

  const add = (s: string) => {
    if (s.length >= 2) stems.add(s);
  };

  // Ruchome „e” w mianowniku (Marek→mark, Tomek→tomk, Piotrek→piotrk, Maciek→mack, Paweł→pawl, Kacper→kacpr)
  const iekMatch = /^([a-z]{2,})iek$/.exec(t);
  if (iekMatch) {
    add(iekMatch[1] + "k");
    add(iekMatch[1] + "ck");
  }
  const ekMatch = /^([a-z]{2,})ek$/.exec(t);
  if (ekMatch) add(ekMatch[1] + "k");
  const elMatch = /^([a-z]{2,})el$/.exec(t);
  if (elMatch) add(elMatch[1] + "l");
  const erMatch = /^([a-z]{2,})er$/.exec(t);
  if (erMatch) add(erMatch[1] + "r");

  // Końcówki fleksyjne (od najdłuższych)
  const suffixes = ["owi", "iem", "em", "ie", "ii", "ia", "iu", "ow", "om", "am", "im"];
  for (let i = 0; i < suffixes.length; i++) {
    const suf = suffixes[i];
    if (t.length - suf.length >= 2 && t.endsWith(suf)) {
      const base = t.slice(0, t.length - suf.length);
      add(base);
      // Palatalizacje w celowniku/miejscowniku: Tacie → tac → tat, Siostrze → siostrz → siostr, Magdzie → magdz → magd
      if (suf === "ie" && base.length >= 3 && base.endsWith("c")) {
        add(base.slice(0, -1) + "t");
      }
      if (suf === "ie" && base.length >= 4 && base.endsWith("dz")) {
        add(base.slice(0, -2) + "d");
      }
    }
  }
  if (t.length >= 4 && /[aeyiou]$/.test(t)) {
    const base = t.slice(0, -1);
    add(base);
    if (t.endsWith("e") && base.length >= 4 && base.endsWith("rz")) {
      add(base.slice(0, -2) + "r");
    }
  }
  if (t.length === 3 && t.endsWith("i")) {
    add(t.slice(0, -1));
  }

  return Array.from(stems);
}

function tokenizeNormalized(raw: string): string[] {
  return stripPolishDiacritics(raw)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function scoreContactMatch(query: string, displayName: string): number {
  const qNorm = stripPolishDiacritics(query).trim().replace(/\s+/g, " ");
  const cNorm = stripPolishDiacritics(displayName).trim().replace(/\s+/g, " ");
  if (!qNorm || !cNorm) return 0;
  if (qNorm === cNorm) return 100;

  const qTokens = tokenizeNormalized(qNorm);
  const cTokens = tokenizeNormalized(cNorm);
  if (!qTokens.length || !cTokens.length) return 0;

  const cTokenSet = new Set(cTokens);
  const cStemSets = cTokens.map((ct) => new Set(polishNameStems(ct)));

  let exactMatches = 0;
  let stemMatches = 0;
  let prefixMatches = 0;

  for (let i = 0; i < qTokens.length; i++) {
    const qt = qTokens[i];
    if (cTokenSet.has(qt)) {
      exactMatches += 1;
      stemMatches += 1;
      continue;
    }
    const qStems = polishNameStems(qt);
    let hitStem = false;
    for (let j = 0; j < cStemSets.length; j++) {
      const cSet = cStemSets[j];
      for (let k = 0; k < qStems.length; k++) {
        if (cSet.has(qStems[k])) {
          hitStem = true;
          break;
        }
      }
      if (hitStem) break;
    }
    if (hitStem) {
      stemMatches += 1;
      continue;
    }
    if (qt.length >= 3 && cTokens.some((ct) => ct.startsWith(qt))) {
      prefixMatches += 1;
    }
  }

  if (exactMatches === qTokens.length) return cTokens.length === qTokens.length ? 96 : 90;
  if (stemMatches === qTokens.length) return cTokens.length === qTokens.length ? 86 : 80;
  if (stemMatches + prefixMatches === qTokens.length && stemMatches > 0) return 68;
  if (qTokens.length === 1 && prefixMatches === 1) return 52;
  if (qNorm.length >= 4 && cNorm.startsWith(qNorm)) return 45;
  return 0;
}

/** Pure: dopasuj nazwę (również odmienioną po polsku) do listy kontaktów z wykrywaniem niejednoznaczności. */
export function matchPolishContactCandidates(
  query: string,
  contacts: ContactCandidate[],
): ContactMatchResult {
  const valid: ContactCandidate[] = [];
  for (let i = 0; i < contacts.length; i++) {
    const c = contacts[i];
    if (!c.displayName.trim()) continue;
    const numericPhones = c.phones
      .map((p) => String(p || "").trim())
      .filter((p) => p.replace(/\D/g, "").length >= 3);
    if (numericPhones.length > 0) {
      valid.push({ displayName: c.displayName, phones: numericPhones });
    }
  }
  if (!valid.length) return { status: "not_found" };

  let bestScore = 0;
  let bestList: ContactCandidate[] = [];

  for (let i = 0; i < valid.length; i++) {
    const c = valid[i];
    const score = scoreContactMatch(query, c.displayName);
    if (score <= 0) continue;
    if (score > bestScore) {
      bestScore = score;
      bestList = [c];
    } else if (score === bestScore) {
      bestList.push(c);
    }
  }

  if (!bestList.length) return { status: "not_found" };
  if (bestList.length === 1) {
    const chosen = bestList[0];
    return { status: "matched", contact: chosen, number: chosen.phones[0] };
  }
  // Deduplikacja po nazwie i numerze (ten sam kontakt zsynchronizowany z 2 kont)
  const uniqueByPhone = new Map<string, ContactCandidate>();
  for (let i = 0; i < bestList.length; i++) {
    const c = bestList[i];
    const key = last9Digits(c.phones[0]) || c.displayName.toLowerCase();
    if (!uniqueByPhone.has(key)) uniqueByPhone.set(key, c);
  }
  const distinct = Array.from(uniqueByPhone.values());
  if (distinct.length === 1) {
    return { status: "matched", contact: distinct[0], number: distinct[0].phones[0] };
  }
  return { status: "ambiguous", candidates: distinct.slice(0, 5) };
}

function last9Digits(phone: string): string {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length >= 7 ? digits.slice(-9) : digits;
}

function normalizePhoneCandidate(raw: string): string {
  const cleaned = String(raw || "").replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
  const digits = cleaned.replace(/\D/g, "");
  return digits.length >= 7 && digits.length <= 15 && !/[a-zA-ZąćęłńóśźżĄĆĘŁŃÓŚŹŻ]{2,}/.test(raw) ? cleaned : "";
}

const LAST_PEER_REF_RE = /^(?:ostatni(?:ego|emu)?\s+(?:nadawc[ęeay]|sms(?:a)?|numer(?:u)?|kontakt(?:u)?)|niego|niej|mu|jej|nadawc[ęeay]|ten\s+numer)$/i;

function extractContactCandidates(rawContacts: Array<{ name?: { display?: string | null; given?: string | null; family?: string | null } | null; phones?: Array<{ number?: string | null }> | null }>): ContactCandidate[] {
  const out: ContactCandidate[] = [];
  for (let i = 0; i < rawContacts.length; i++) {
    const c = rawContacts[i];
    const display =
      (c.name?.display || "").trim() ||
      [c.name?.given, c.name?.family].filter((p) => typeof p === "string" && p.trim()).join(" ").trim();
    const phones = (c.phones || [])
      .map((p) => String(p?.number || "").trim())
      .filter((p) => p.replace(/\D/g, "").length >= 3);
    if (display && phones.length > 0) {
      out.push({ displayName: display, phones });
    }
  }
  return out;
}

async function resolveContact(name: string): Promise<ContactMatchResult> {
  const perm = await Contacts.requestPermissions();
  if (perm?.contacts && perm.contacts !== "granted") {
    return { status: "permission_denied" };
  }
  const { contacts } = await Contacts.getContacts({ projection: { name: true, phones: true } });
  return matchPolishContactCandidates(name, extractContactCandidates(contacts || []));
}

/**
 * Ciche wczytanie mapy kontaktów (wyłącznie gdy uprawnienie READ_CONTACTS jest już przyznane —
 * nigdy nie wyskakuje oknem zgody podczas odczytu SMS).
 */
export async function lookupContactsForSmsQuiet(): Promise<{
  byLast9Digits: Map<string, string>;
  resolveQueryPhones: (q: string) => string[];
}> {
  const empty = { byLast9Digits: new Map<string, string>(), resolveQueryPhones: () => [] as string[] };
  if (!Capacitor.isNativePlatform()) return empty;
  try {
    const perm = await Contacts.checkPermissions();
    if (perm?.contacts !== "granted") return empty;
    const { contacts } = await Contacts.getContacts({ projection: { name: true, phones: true } });
    const parsed = extractContactCandidates(contacts || []);
    const byLast9Digits = new Map<string, string>();
    for (let i = 0; i < parsed.length; i++) {
      const c = parsed[i];
      for (let j = 0; j < c.phones.length; j++) {
        const key = last9Digits(c.phones[j]);
        if (key && !byLast9Digits.has(key)) {
          byLast9Digits.set(key, c.displayName);
        }
      }
    }
    const resolveQueryPhones = (q: string): string[] => {
      const trimmed = String(q || "").trim();
      if (!trimmed) return [];
      const phones: string[] = [];
      for (let i = 0; i < parsed.length; i++) {
        const c = parsed[i];
        if (scoreContactMatch(trimmed, c.displayName) >= 52) {
          for (let j = 0; j < c.phones.length; j++) {
            const k = last9Digits(c.phones[j]);
            if (k) phones.push(k);
          }
        }
      }
      return Array.from(new Set(phones));
    };
    return { byLast9Digits, resolveQueryPhones };
  } catch {
    return empty;
  }
}

export async function callContact(name: string): Promise<string> {
  const trimmed = String(name || "").trim();
  const directNum = normalizePhoneCandidate(trimmed);
  if (directNum) return call(directNum);

  if (LAST_PEER_REF_RE.test(trimmed)) {
    const peer = getLastReadSmsPeer();
    if (peer?.address) {
      if (peer.address.replace(/\D/g, "").length < 3) {
        return `Nadawca ostatniego SMS-a („${peer.address}”) to nadawca alfanumeryczny — nie można na niego bezpośrednio odpowiedzieć ani zadzwonić.`;
      }
      return call(peer.address);
    }
  }

  if (!Capacitor.isNativePlatform()) return "Dostęp do kontaktów działa tylko w aplikacji na telefonie.";
  try {
    const res = await resolveContact(trimmed);
    if (res.status === "permission_denied") {
      return "Brak uprawnienia do odczytu kontaktów — przyznaj dostęp do Kontaktów w Ustawieniach aplikacji JARVIS.";
    }
    if (res.status === "ambiguous") {
      const opts = res.candidates.map((c) => `${c.displayName} (${c.phones[0]})`).join(", ");
      return `Znalazłem kilka pasujących kontaktów dla „${trimmed}”: ${opts}. Doprecyzuj, do kogo mam zadzwonić.`;
    }
    if (res.status === "not_found") return `Nie znalazłem kontaktu „${trimmed}” z numerem telefonu.`;
    return call(res.number);
  } catch {
    return "Nie udało się odczytać kontaktów (brak uprawnień?).";
  }
}

export async function textContact(
  name: string,
  body?: string,
  opts?: { draftOnly?: boolean },
): Promise<string> {
  const trimmed = String(name || "").trim();
  const directNum = normalizePhoneCandidate(trimmed);
  if (directNum) return sms(directNum, body, { draftOnly: opts?.draftOnly, skipContactLookup: true });

  if (LAST_PEER_REF_RE.test(trimmed)) {
    const peer = getLastReadSmsPeer();
    if (peer?.address) {
      if (peer.address.replace(/\D/g, "").length < 3) {
        return `Nadawca ostatniego SMS-a („${peer.address}”) to nadawca alfanumeryczny — nie można na niego bezpośrednio odpowiedzieć ani zadzwonić.`;
      }
      return sms(peer.address, body, {
        recipientLabel: peer.contactName || peer.address,
        draftOnly: opts?.draftOnly,
        skipContactLookup: true,
      });
    }
  }

  if (!Capacitor.isNativePlatform()) return "Dostęp do kontaktów działa tylko w aplikacji na telefonie.";
  try {
    const res = await resolveContact(trimmed);
    if (res.status === "permission_denied") {
      return "Brak uprawnienia do odczytu kontaktów — przyznaj dostęp do Kontaktów w Ustawieniach aplikacji JARVIS.";
    }
    if (res.status === "ambiguous") {
      const optsText = res.candidates.map((c) => `${c.displayName} (${c.phones[0]})`).join(", ");
      return `Znalazłem kilka pasujących kontaktów dla „${trimmed}”: ${optsText}. Doprecyzuj, do kogo mam wysłać SMS.`;
    }
    if (res.status === "not_found") return `Nie znalazłem kontaktu „${trimmed}” z numerem telefonu.`;
    return sms(res.number, body, {
      recipientLabel: res.contact.displayName,
      draftOnly: opts?.draftOnly,
      skipContactLookup: true,
    });
  } catch {
    return "Nie udało się odczytać kontaktów (brak uprawnień?).";
  }
}
