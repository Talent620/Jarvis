// Czyste funkcje pomocnicze mózgu (bez zależności runtime) — łatwe do testowania.
import type { FallbackReasonKind } from "./providers/types";

/** Wykryj pustą lub zastępczą odpowiedź modelu ("", "…", "..."), aby failover przełączył na kolejny mózg. */
export function isEmptyModelText(text?: string): boolean {
  const t = String(text || "").trim();
  return !t || t === "…" || t === "...";
}

/** Wykryj timeout lub ciszę dostawcy (np. Stall Watchdog w brain.ts, HTTP 408/504, zacięty strumień). */
export function isStallOrTimeoutError(msg: string): boolean {
  return /timeout|timed?.?out|\b(408|504)\b|dostawca ai (?:milczy|nie odpowiada)|milczy — prze[łl][aą]czam|nie odpowiada — prze[łl][aą]czam|strumie[ńn] odpowiedzi ai zatrzyma[łl] si[eę]|przekroczono czas oczekiwania/i.test(
    msg || "",
  );
}

/** Wykryj błąd nieistniejącego, wycofanego lub błędnie przypisanego modelu (do auto-naprawy na defaultModel). */
export function isModelMismatchError(msg: string): boolean {
  if (isUnsupportedToolsError(msg)) return false;
  return /not a valid model|invalid model|model.{0,6}not.{0,6}found|model_not_found|does not exist|unsupported model|decommissioned|deprecated|reached its end of life|end of life|\b410\b|no endpoints|no allowed providers/i.test(
    msg || "",
  );
}

// Błędy, przy których warto spróbować kolejnego dostawcy (brak kredytów, limit,
// autoryzacja, timeout/zacięcie watchdoga, martwy tunel Cloudflare/Colab 52x/530, HTML/JSON, pusta odpowiedź, martwy model).
export function shouldFallback(msg: string): boolean {
  return (
    /credit|billing|insufficient|quota|exceeded|rate.?limit|too low|payment|unauthorized|invalid.?api|forbidden|overloaded|unavailable|bad gateway|bad request|unprocessable|service error|internal server error|cloudflare|tunnel|origin is unreachable|unexpected token|not valid json|<!doctype|<html|pusta odpowied[źz]|empty response|no choices|cors|invalid authentication|oauth 2 access token|api key not valid|reached its end of life|end of life|\b(400|401|402|403|404|408|410|413|422|429|500|502|503|504|520|521|522|523|524|525|526|529|530)\b/i.test(
      msg,
    ) ||
    isModelMismatchError(msg) ||
    isStallOrTimeoutError(msg) ||
    isContextLengthError(msg) ||
    isUnsupportedToolsError(msg)
  );
}

export const isNetworkError = (msg: string): boolean =>
  /failed to fetch|fetch failed|load failed|network|networkerror|timeout|abort|failed to connect|connection refused|econnrefused|err_connection|could not connect|unable to connect|err_name_not_resolved|dns|cloudflare|tunnel|\b(408|504|520|521|522|523|524|530)\b/i.test(msg);

// Błąd „na poziomie klucza" — limit, wyczerpany kredyt lub zła autoryzacja. Przy
// takim warto najpierw spróbować INNEGO klucza tego samego dostawcy (rotacja),
// zanim zejdziemy do kolejnego dostawcy.
export function isKeyError(msg: string): boolean {
  return /rate.?limit|too many requests|quota|exceeded|insufficient|credit|billing|payment|too low|unauthorized|invalid.?api|forbidden|invalid authentication|oauth 2 access token|api key not valid|\b(401|402|403|429)\b/i.test(
    msg,
  );
}

/** Wykryj przekroczenie okna kontekstu modelu (HTTP 413 / prompt too long / context_length_exceeded / exceeds context size). */
export function isContextLengthError(msg: string): boolean {
  return /\b413\b|context.?(?:length|size|window)|maximum context|prompt (?:is )?too long|too many tokens|request too large|string too long|exceeds the (?:maximum number of tokens|available context)|przekroczono kontekst modelu/i.test(
    msg || "",
  );
}

/** Wykryj model nieobsługujący wywoływania narzędzi (function calling / tools — w tym OpenRouter "No endpoints found that support tool use"). */
export function isUnsupportedToolsError(msg: string): boolean {
  return /does not support tools|tool.?use.*not support|not support.*tool|support tool.?use|no endpoints.*tool|function calling.*not (?:enabled|support)|tools (?:are )?not (?:yet )?support|tool_choice.*not support|cannot use tools/i.test(
    msg || "",
  );
}

/**
 * Sklasyfikuj REALNY błąd dostawcy do strukturalnej klasy powodu failoveru.
 * Kolejność ma znaczenie: timeout przed offline (timeout to podzbiór wzorców sieciowych),
 * auth przed quota (403 bywa w obu kontekstach — tu liczy się dostęp). „unknown" to uczciwa
 * odpowiedź, gdy nic nie pasuje — NIGDY nie zgadujemy ładniejszej przyczyny.
 */
export function classifyFailoverReason(msg: string): FallbackReasonKind {
  const m = msg || "";
  if (isStallOrTimeoutError(m) || /abort/i.test(m)) return "timeout";
  if (/\b(401|403)\b|unauthorized|forbidden|invalid.?api|invalid authentication|oauth 2 access token|api key not valid|brak.{0,20}klucza/i.test(m)) return "auth";
  if (/rate.?limit|too many requests|quota|exceeded|insufficient|credit|billing|payment|too low|\b(402|429)\b/i.test(m)) return "quota";
  if (isNetworkError(m)) return "offline";
  if (/overloaded|unavailable|no endpoints|no allowed providers|not a valid model|invalid model|model.{0,3}not.{0,3}found|does not exist|unsupported model|reached its end of life|end of life|\b(404|410|500|502|503|529)\b|bezpiecznik|pomijam/i.test(m)) return "unavailable";
  return "unknown";
}

/**
 * Rejestr dokładnych podciągów sekretów w pamięci procesu (o długości >= 10 znaków),
 * używany przez `sanitizeFailReason` obok wzorców prefiksowych, aby bezprefiksowe klucze
 * (np. Cohere / Mistral) nigdy nie wyciekły do UI/logów. ES2019 safe.
 */
const registeredSecrets: string[] = [];

export function registerSecretForRedaction(secret: string): void {
  const clean = String(secret || "").trim();
  if (clean.length < 10 || clean.indexOf("__jarvis_") === 0) return;
  if (registeredSecrets.indexOf(clean) === -1) {
    registeredSecrets.push(clean);
    registeredSecrets.sort((a, b) => b.length - a.length);
  }
}

export function clearRegisteredSecretsForTests(): void {
  registeredSecrets.length = 0;
}

/**
 * Odkaź powód failoveru zanim trafi do UI/głosu/logów: bez sekretów (klucze API, tokeny, hasła URL,
 * query params ?key=, JSON secrets, 16-znakowe hasła aplikacji SMTP, bezprefiksowe sekrety >= 10 zn.), bez stack trace'ów.
 */
export function sanitizeFailReason(reason: string, maxLen = 140): string {
  let r = (reason || "").split(/\r?\n/)[0]; // pierwsza linia — stack trace nigdy nie wychodzi do UI
  // Dokładna redakcja każdego zarejestrowanego sekretu (>= 10 znaków)
  for (let i = 0; i < registeredSecrets.length; i++) {
    const sec = registeredSecrets[i];
    if (sec.length >= 10 && r.indexOf(sec) !== -1) {
      r = r.split(sec).join("[REDACTED]");
    }
  }
  // Poświadczenia w URL (np. postgres://user:pass@host, https://user:secret@host)
  r = r.replace(/(:\/\/[^/\s:@]+:)[^@\s/]+@/g, "$1***@");
  // Parametry query ?key= / &api_key= / &token= / &access_token= / &password= / &secret=
  r = r.replace(/([?&](?:api[_-]?key|key|token|access_token|refresh_token|client_secret|secret|password|pass)=)[^&\s#"']+/gi, "$1***");
  // Pola JSON / obiektów z cudzysłowami: "api_key": "...", "password": "...", "token": "..."
  r = r.replace(/(["']?(?:api[_-]?key|x-api-key|x-goog-api-key|authorization|token|access_token|refresh_token|client_secret|secret|password|pass|smtpPass)["']?\s*[:=]\s*["'])[^"']+(["'])/gi, "$1***$2");
  // Nagłówki Bearer / Basic oraz typowe prefiksy kluczy (NVIDIA, xAI, Cerebras, Mistral, Google OAuth, OpenAI, Groq, GitHub)
  r = r.replace(/(sk-ant-|sk-or-v1-|sk-|AIza|ya29\.|1\/\/|gsk_|ghp_|gho_|ghu_|ghs_|ghr_|github_pat_|KGAT_|KGRT_|nvapi-|xai-|csk-|mstrl_|xox[baprs]-|api[_-]?key\s*[=:]\s*|token\s*[=:]\s*|password\s*[=:]\s*|pass\s*[=:]\s*|bearer\s+|basic\s+)[A-Za-z0-9_\-+=/~.]{4,}/gi, "$1[REDACTED]");
  // 16-znakowe Hasła Aplikacji Google/SMTP zapisane w 4 grupach po 4 litery (np. "abcd efgh ijkl mnop")
  if (/smtp|gmail|poczt|has[łl]o|pass|auth|login/i.test(r)) {
    r = r.replace(/\b[a-z]{4}(?:\s+[a-z]{4}){3}\b/gi, "***");
  }
  // Gołe długie sekrety (base64/hex 24+ znaków) — zbyt podobne do kluczy, by je pokazywać.
  r = r.replace(/\b[A-Za-z0-9_-]{24,}\b/g, "***");
  r = r.replace(/\s+/g, " ").trim();
  const limit = Number.isFinite(maxLen) && maxLen > 20 ? maxLen : 140;
  if (r.length > limit) r = r.slice(0, limit - 1).trimEnd() + "…";
  return r;
}

// Przetłumacz techniczny błąd na zrozumiały komunikat.
export function humanize(msg: string): string {
  // Lokalny serwer modelu (Ollama, port 11434) nieosiągalny — częste przy Tailscale/wyłączonym PC.
  // Łapiemy PRZED ogólnym błędem sieci, bo wymaga innej rady (uruchom serwer / przełącz na chmurę).
  if ((/\b11434\b|ollama/i.test(msg)) && /failed to connect|connection refused|econnrefused|could not connect|unable to connect|failed to fetch|fetch failed|timeout|network/i.test(msg))
    return "Nie mogę połączyć się z lokalnym serwerem modelu (Ollama). Sprawdź, czy komputer jest włączony, Ollama działa i jest w sieci (np. Tailscale połączony) — albo przełącz mózg na chmurę w ⚙ → AI.";
  if (/strumie[ńn] odpowiedzi ai zatrzyma[łl] si[eę]/i.test(msg))
    return "Połączenie ze strumieniem modelu AI urwało się w połowie odpowiedzi.";
  if (/dostawca ai (?:milczy|nie odpowiada)|milczy — prze[łl][aą]czam|nie odpowiada — prze[łl][aą]czam/i.test(msg))
    return "Model AI odpowiadał zbyt długo i przekroczył limit oczekiwania.";
  if (isNetworkError(msg)) return "Brak połączenia z usługą AI. Sprawdź internet i klucz API (⚙ Ustawienia).";
  if (/oauth 2 access token|invalid authentication credentials|api key not valid/i.test(msg))
    return "Klucz Gemini jest pusty lub nieprawidłowy. Wklej poprawny klucz w ⚙ → AI (Szybki start) — darmowy: aistudio.google.com/apikey.";
  if (/401|unauthorized|invalid.?api|forbidden|403/i.test(msg))
    return "Klucz API jest nieprawidłowy, wygasł lub nie ma dostępu — sprawdź go w ⚙ Ustawienia.";
  if (/credit|billing|too low|payment|quota|insufficient/i.test(msg))
    return "Wybrany dostawca nie ma środków/limitu. Przełącz dostawcę lub dodaj inny klucz w ⚙.";
  if (/no endpoints|no allowed providers|not a valid model|invalid model|model.{0,3}not.{0,3}found|does not exist|unsupported model|404/i.test(msg))
    return "Wybrany model AI jest chwilowo niedostępny (np. darmowy model bez endpointów). Wybierz inny model lub dostawcę w ⚙ → AI.";
  return msg;
}

// Żądania-AKCJE — wymagają NARZĘDZI (leady, e-mail, kalendarz, dom, przypomnienia, zakupy…).
// Tryb konsylium nie ma narzędzi (tylko deliberacja), więc takie prośby MUSZĄ iść ścieżką
// jednego mózgu z toolami — inaczej JARVIS „odmawia", twierdząc że nie potrafi.
export function isActionRequest(text: string): boolean {
  const t = text || "";
  return /(znajd[źz]|wyszukaj\s+(lead|firm|klient)|\blead(y|a|ów)?\b|wy[śs]l[ij]|roze[śs]l[ij]|mailing|ofert\w*\s+do|dodaj\s+(do\s+)?(kalendarz|list|zadani|notatk|wydarzeni|zakup)|przypomnij|ustaw\s+(przypomnien|alarm|minutnik|budzik|stoper)|zadzwo[ńn]|zaplanuj\s+(spotkani|wydarzeni|dzie[ńn])|kalendarz|w[łl][aą]cz\b|wy[łl][aą]cz\b|otw[oó]rz\b|\bkup\b|zam[oó]w\b|utw[oó]rz\s+(fiszk|notatk|zadani|scen)|zapisz\s+(lead|kontakt|notatk|zadani))/i.test(t);
}

// Sygnały, że wypowiedź niesie trwałą informację o użytkowniku (pamięć autonomiczna).
export const PERSONAL_CUES =
  /\b(jestem|mam|m[oó]j|moja|moje|moich|lubi[eę]|wol[eę]|nie\s?lubi[eę]|nienawidz[eę]|mieszkam|pracuj[eę]|nazywam|imi[eę]|żona|m[aąż]|partner|dziecko|c[oó]rk|syn|pies|kot|urodzi|adres|alergi|uczulony|dieta|wegeta|wegan|zawsze|nigdy|codziennie|preferuj[eę]|ulubion|zapami[eę]ta|wa[zż]ne|numer|telefon|email|e-mail)/i;
