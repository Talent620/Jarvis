import { AppLauncher } from "@capacitor/app-launcher";
import { store } from "./store";
import { desktop } from "./desktop";
import { gmailComposeUrl, mailtoUrl } from "./glinks";
import { fetchTimeout } from "./http";
import { saMakeCallDirect, saSendSmsDirect, systemActionsAvailable } from "./systemActions";
import { currentVoiceOwner } from "./voiceSession";
import { getLiveSmsDraft, setLiveSmsDraft } from "./liveSmsDraft";

// Otwieranie aplikacji i usług zewnętrznych. Na Androidzie/iOS używa AppLauncher,
// na Windows (.exe) — powłoki systemowej (tel:/sms: → Phone Link, mapy →
// przeglądarka), a w zwykłej przeglądarce robi fallback na window.open.

async function open(url: string): Promise<boolean> {
  // Windows (.exe): powłoka systemowa obsługuje protokoły (tel:, sms:, mailto:,
  // http:) tak jak natywna aplikacja — inaczej niż martwe window.open("tel:…").
  const d = desktop();
  if (d) {
    const r = await d.open(url).catch(() => "err");
    if (r === "ok") return true;
  }
  try {
    const { value } = await AppLauncher.canOpenUrl({ url }).catch(() => ({ value: false }));
    if (value) {
      await AppLauncher.openUrl({ url });
      return true;
    }
  } catch {
    /* fallthrough do przeglądarki */
  }
  try {
    window.open(url, "_blank", "noopener");
    return true;
  } catch {
    return false;
  }
}

const q = (s: string) => encodeURIComponent(s.trim());

/** Znane usługi -> budowanie URL (preferujemy deep-linki, fallback to web). */
export async function openService(service: string, query?: string): Promise<string> {
  const s = service.toLowerCase().trim();
  const Q = query ? q(query) : "";

  const map: Record<string, string> = {
    spotify: query ? `https://open.spotify.com/search/${Q}` : "https://open.spotify.com",
    youtube: query ? `https://www.youtube.com/results?search_query=${Q}` : "https://www.youtube.com",
    netflix: "https://www.netflix.com",
    maps: query ? `https://www.google.com/maps/search/${Q}` : "https://www.google.com/maps",
    google: query ? `https://www.google.com/search?q=${Q}` : "https://www.google.com",
    gmail: "https://mail.google.com",
    whatsapp: query ? `https://wa.me/?text=${Q}` : "https://web.whatsapp.com",
    messenger: "https://www.messenger.com",
    instagram: "https://www.instagram.com",
    facebook: "https://www.facebook.com",
    tiktok: "https://www.tiktok.com",
    allegro: query ? `https://allegro.pl/listing?string=${Q}` : "https://allegro.pl",
    olx: query ? `https://www.olx.pl/oferty/q-${Q}/` : "https://www.olx.pl",
    twitter: "https://twitter.com",
    x: "https://twitter.com",
  };

  const url = map[s];
  if (!url) return `Nie znam usługi „${service}”. Spróbuj: spotify, youtube, maps, gmail, whatsapp, allegro…`;
  const ok = await open(url);
  return ok ? `Otwieram ${service}${query ? ` — „${query}”` : ""}.` : `Nie udało się otworzyć ${service}.`;
}

export async function openUrl(url: string): Promise<string> {
  const raw = String(url || "").trim();
  if (!raw) return "Podaj adres URL do otwarcia.";
  const candidate = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return `Nieprawidłowy adres URL: ${raw}.`;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return `Zablokowano niedozwolony protokół (${parsed.protocol}) — dozwolone są wyłącznie adresy http:// oraz https://.`;
  }
  const ok = await open(parsed.href);
  return ok ? `Otwieram: ${parsed.href}.` : `Nie udało się otworzyć: ${parsed.href}.`;
}

// Zostaw tylko cyfry i wiodący „+" (usuwa spacje, myślniki, nawiasy).
const cleanNum = (n: string) => (n || "").replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");

export async function call(number: string): Promise<string> {
  const clean = cleanNum(number);
  if (!clean) return "Podaj poprawny numer telefonu.";
  if (systemActionsAvailable()) {
    const direct = await saMakeCallDirect(clean, true);
    if (direct.calledDirect) {
      return `📞 Dzwonię bezpośrednio pod ${number}.`;
    }
    if (direct.fallbackOpened) {
      return `📞 Otworzyłem numer ${number} w telefonie — kliknij zieloną słuchawkę (żeby dzwonił sam od razu, przyznaj raz uprawnienie Telefon w Ustawieniach → ⚡ Autonomia telefonu).`;
    }
  }
  const ok = await open(`tel:${clean}`);
  return ok ? `Dzwonię pod ${number}.` : "Nie udało się rozpocząć połączenia.";
}

/**
 * Otwórz GOTOWY e-mail (adres + temat + treść) do wysłania jednym tapnięciem —
 * uniwersalny fallback, działa wszędzie bez konfiguracji: telefon/.exe → natywny
 * klient poczty (mailto:), przeglądarka bez klienta → edytor Gmaila w sieci.
 */
export async function openCompose(to: string, subject: string, body: string): Promise<string> {
  const mail = mailtoUrl(to, subject, body);
  const d = desktop();
  if (d) {
    const r = await d.open(mail).catch(() => "err");
    if (r === "ok") return `Otworzyłem gotowy e-mail do ${to} — sprawdź i wyślij.`;
  }
  try {
    const { value } = await AppLauncher.canOpenUrl({ url: mail }).catch(() => ({ value: false }));
    if (value) {
      await AppLauncher.openUrl({ url: mail });
      return `Otworzyłem gotowy e-mail do ${to} — sprawdź i wyślij.`;
    }
  } catch {
    /* brak natywnego klienta → edytor Gmaila */
  }
  try {
    window.open(gmailComposeUrl(to, subject, body), "_blank", "noopener");
    return `Otworzyłem gotowy e-mail do ${to} w Gmailu — sprawdź i wyślij.`;
  } catch {
    return `Nie udało się otworzyć edytora poczty. Adres: ${to}, temat: „${subject}".`;
  }
}

export async function sms(
  number: string,
  body?: string,
  opts?: { recipientLabel?: string; draftOnly?: boolean; skipContactLookup?: boolean },
): Promise<string> {
  const rawTarget = String(number || "").trim();
  const clean = cleanNum(rawTarget);
  const digits = clean.replace(/\D/g, "");
  if (!opts?.skipContactLookup && (!clean || digits.length < 3) && /[a-zA-ZąćęłńóśźżĄĆĘŁŃÓŚŹŻ]{2,}/.test(rawTarget)) {
    const { textContact } = await import("./deviceContacts");
    return textContact(rawTarget, body, { draftOnly: opts?.draftOnly });
  }
  if (!clean || digits.length < 3) return "Podaj poprawny numer telefonu.";

  const label = (opts?.recipientLabel || rawTarget).trim() || clean;
  const trimmedBody = String(body || "").trim();
  const inLiveVoice = currentVoiceOwner() === "live";

  if (opts?.draftOnly === true || (inLiveVoice && !trimmedBody)) {
    setLiveSmsDraft({
      recipientLabel: label,
      number: clean,
      body: trimmedBody,
      status: "draft",
      detail: trimmedBody ? "Szkic gotowy do wysłania" : "Podyktuj lub wpisz treść wiadomości",
    });
    if (trimmedBody) {
      return `📝 Przygotowałem szkic SMS do ${label} (${clean}): „${trimmedBody}”. Użytkownik widzi go na ekranie rozmowy — po potwierdzeniu wywołaj ponownie z draftOnly=false, aby wysłać.`;
    }
    return `📝 Otworzyłem szkic SMS do ${label} (${clean}) na ekranie rozmowy — zapytaj użytkownika, co napisać, i wywołaj narzędzie ponownie z treścią wiadomości.`;
  }

  if (systemActionsAvailable() && trimmedBody) {
    if (inLiveVoice) {
      setLiveSmsDraft({
        recipientLabel: label,
        number: clean,
        body: trimmedBody,
        status: "sending",
        detail: "Wysyłam SMS…",
      });
    }
    const direct = await saSendSmsDirect(clean, trimmedBody, true);
    if (direct.sentDirect) {
      if (inLiveVoice || getLiveSmsDraft()) {
        setLiveSmsDraft({
          recipientLabel: label,
          number: clean,
          body: trimmedBody,
          status: "sent",
          detail: "Wysłano bezpośrednio",
        });
      }
      return `✅ SMS wysłany bezpośrednio do ${label}${label !== clean ? ` (${clean})` : ""} („${trimmedBody}”).`;
    }
    if (direct.fallbackOpened) {
      if (inLiveVoice) {
        setLiveSmsDraft({
          recipientLabel: label,
          number: clean,
          body: trimmedBody,
          status: "draft",
          detail: "Otwarto systemową aplikację SMS — kliknij Wyślij",
        });
      }
      const hint = direct.needsRestrictedUnlock
        ? " Żeby następnym razem wysyłał sam od A do Z na Androidzie 15/16, kliknij raz w Ustawieniach → ⚡ Autonomia telefonu → Odblokuj SMS."
        : "";
      return `📱 Otworzyłem gotowy SMS do ${label} („${trimmedBody}”) — kliknij Wyślij.${hint}`;
    }
    if (!direct.unsupported && direct.ok === false && direct.detail) {
      if (inLiveVoice) {
        setLiveSmsDraft({
          recipientLabel: label,
          number: clean,
          body: trimmedBody,
          status: "error",
          detail: direct.detail,
        });
      }
      return `⚠️ Nie udało się wysłać SMS bezpośrednio: ${direct.detail}`;
    }
  }
  // „?body=" działa najszerzej na Androidzie; iOS akceptuje też ten format.
  const url = `sms:${clean}${trimmedBody ? `?body=${q(trimmedBody)}` : ""}`;
  const ok = await open(url);
  return ok
    ? `Otwieram wiadomość do ${label}${trimmedBody ? ` z treścią: „${trimmedBody}"` : ""} — wystarczy wysłać.`
    : "Nie udało się otworzyć wiadomości.";
}

export async function navigate(destination: string): Promise<string> {
  const ok = await open(`https://www.google.com/maps/dir/?api=1&destination=${q(destination)}`);
  return ok ? `Wyznaczam trasę do: ${destination}.` : "Nie udało się otworzyć nawigacji.";
}

// Sterowanie smart home przez REST API Home Assistant.
// entityId np. "light.salon", "switch.czajnik", "climate.sypialnia".
export async function smartHome(
  entityId: string,
  action: "on" | "off" | "toggle",
): Promise<string> {
  const { homeAssistantUrl, homeAssistantToken, proxyUrl } = store.settings;
  if (!homeAssistantUrl || !homeAssistantToken) {
    return "Home Assistant nie jest skonfigurowany. Dodaj adres i token w ⚙ Ustawienia.";
  }
  const cleanEntity = String(entityId || "").trim();
  if (!/^[a-z0-9_]+\.[a-z0-9_]+$/i.test(cleanEntity)) {
    return `Nieprawidłowy identyfikator urządzenia Home Assistant („${cleanEntity}”) — użyj formatu domena.nazwa (np. light.salon).`;
  }
  const domain = cleanEntity.split(".")[0];
  const service = action === "on" ? "turn_on" : action === "off" ? "turn_off" : "toggle";
  const base = homeAssistantUrl.replace(/\/$/, "");
  const target = `${base}/api/services/${domain}/${service}`;
  const url = proxyUrl ? `${proxyUrl}/passthrough?u=${encodeURIComponent(target)}` : target;
  try {
    const res = await fetchTimeout(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${homeAssistantToken}`,
      },
      body: JSON.stringify({ entity_id: cleanEntity }),
    }, 12000);
    if (!res.ok) return `Home Assistant odrzucił żądanie (${res.status}).`;
    const label = action === "on" ? "włączone" : action === "off" ? "wyłączone" : "przełączone";
    return `Gotowe — ${entityId} ${label}.`;
  } catch (e) {
    return `Nie udało się połączyć z Home Assistant: ${e instanceof Error ? e.message : String(e)}`;
  }
}
