/**
 * kaggleRestClient.ts — Bezpośredni klient Kaggle REST API v1 dla Android APK (Standalone) i przeglądarki.
 *
 * - Omija blokadę CORS w Android WebView przez bezpośrednie wywołania `CapacitorHttp.request(...)` z `@capacitor/core`,
 *   bez włączania globalnego patcha `window.fetch` (zachowuje ReadableStream/SSE dla LLM i Live Audio).
 * - Kieruje zapytania na kanoniczny adres `https://www.kaggle.com/api/v1` (z `www.`, zero redirectów 301/308
 *   obcinających nagłówek `Authorization`).
 * - Obsługuje oba formaty uwierzytelniania: nowy token `KGAT_...` (`Bearer`) i klasyczny `kaggle.json` (`Basic`).
 * - 100% ES2019 / Chrome 79 (Samsung S9) safe — zero lookbehindów regexowych i zero `\p{...}`.
 */

import { CapacitorHttp, type HttpOptions, type HttpResponse } from "@capacitor/core";

export const KAGGLE_REST_API_BASE = "https://www.kaggle.com/api/v1";

export type KaggleHttpTransport = (options: HttpOptions) => Promise<HttpResponse>;

let customHttpTransportForTests: KaggleHttpTransport | null = null;

export function setKaggleHttpTransportForTests(fn: KaggleHttpTransport | null): void {
  customHttpTransportForTests = fn;
}

export interface ParsedKaggleCredentials {
  ok: boolean;
  authMethod: "access_token" | "kaggle_json" | "none";
  token: string;
  username: string;
  authHeader: string;
  rawToStore: string;
  error?: string;
}

export interface KaggleErrorDiagnosis {
  messagePl: string;
  phoneVerificationRequired: boolean;
  authInvalid: boolean;
  rateLimited: boolean;
}

export interface KaggleDirectStatusResult {
  ok: boolean;
  installed: true;
  authenticated: boolean;
  authMethod: "access_token" | "kaggle_json" | "none";
  username: string;
  needsUsernameHint?: boolean;
  phoneVerificationRequired?: boolean;
  kernelsCount?: number;
  version: string;
  error: string;
}

export interface KaggleDirectPushSpec {
  id: string;
  title: string;
  code: string;
  enableGpu?: boolean;
  machineShape?: string;
  enableInternet?: boolean;
  isPrivate?: boolean;
  datasetSources?: string[];
  kernelSources?: string[];
  modelSources?: string[];
}

export interface KaggleDirectPushResult {
  ok: boolean;
  kernelSlug: string;
  url?: string;
  versionNumber?: number;
  phoneVerificationRequired?: boolean;
  error: string;
}

export interface KaggleDirectJobStatusResult {
  ok: boolean;
  kernelSlug: string;
  status: "queued" | "running" | "complete" | "error" | "cancelled" | "unknown";
  failureMessage?: string;
  phoneVerificationRequired?: boolean;
  error: string;
}

export interface KaggleDirectOutputResult {
  ok: boolean;
  kernelSlug: string;
  files: string[];
  fileEntries: Array<{ fileName: string; url: string }>;
  log?: string;
  checkpoint?: Record<string, unknown>;
  result?: Record<string, unknown>;
  error: string;
}

/** 100% redakcja sekretów Kaggle (`KGAT_...`, `KGRT_...`, `"key"`, `Basic`/`Bearer`, nagłówki i query). */
export function redactKaggleSecrets(text: string): string {
  let out = String(text || "");
  out = out.replace(/KGAT_[A-Za-z0-9_-]{6,}/g, "[REDACTED:KAGGLE_TOKEN]");
  out = out.replace(/KGRT_[A-Za-z0-9_-]{6,}/g, "[REDACTED:KAGGLE_REFRESH]");
  out = out.replace(
    /(["']?(?:key|token|kaggleApiToken|api[_-]?key)["']?\s*[:=]\s*["'])[^"']+(["'])/gi,
    "$1[REDACTED:KAGGLE_KEY]$2",
  );
  out = out.replace(
    /\b(KAGGLE_API_TOKEN|KAGGLE_KEY|Authorization)\s*[=:]\s*([^\s,;]+)/gi,
    "$1=[REDACTED]",
  );
  out = out.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._\-+/=]{8,}/gi, "$1 [REDACTED]");
  out = out.replace(/([?&#](?:token|lt|access_token|key|api_key)=)[^&\s"'#]+/gi, "$1[REDACTED]");
  return out;
}

function encodeBase64Utf8(input: string): string {
  const bytes = encodeURIComponent(input).replace(/%([0-9A-F]{2})/g, (_, hex) =>
    String.fromCharCode(parseInt(hex, 16)),
  );
  if (typeof btoa === "function") {
    return btoa(bytes);
  }
  const Buf = (globalThis as unknown as { Buffer?: { from: (s: string, enc: string) => { toString: (enc: string) => string } } }).Buffer;
  if (Buf) {
    return Buf.from(input, "utf8").toString("base64");
  }
  return "";
}

function isValidKaggleUsername(raw: string): boolean {
  const s = String(raw || "").trim();
  return s.length >= 2 && s.length <= 64 && /^[A-Za-z0-9_.-]+$/.test(s);
}

/**
 * Uniwersalny parser poświadczeń Kaggle (1-klik ze schowka lub pola tekstowego):
 * - obsługuje nowy token `KGAT_...` (oraz `KAGGLE_API_TOKEN=KGAT_...`, `Bearer KGAT_...`),
 * - obsługuje JSON `{"username":"...","key":"..."}` (także gdy ktoś wkleił `KGAT_` w polu `key`),
 * - obsługuje `KAGGLE_USERNAME=...\nKAGGLE_KEY=...` oraz format `username:key`.
 */
export function parseKaggleCredentialInput(
  rawInput: string,
  fallbackUsername = "",
): ParsedKaggleCredentials {
  const trimmed = String(rawInput || "").trim();
  const cleanFallbackUser = String(fallbackUsername || "").trim();

  if (!trimmed) {
    return {
      ok: false,
      authMethod: "none",
      token: "",
      username: isValidKaggleUsername(cleanFallbackUser) ? cleanFallbackUser : "",
      authHeader: "",
      rawToStore: "",
      error: "Wklej token KGAT_… lub zawartość pliku kaggle.json.",
    };
  }

  // 1) Format JSON (`kaggle.json` lub `{ token / access_token }`)
  if (trimmed.indexOf("{") === 0) {
    try {
      const obj = JSON.parse(trimmed) as Record<string, unknown>;
      const jUser = String(obj.username || obj.user || obj.userName || cleanFallbackUser || "").trim();
      const jTok = String(obj.key || obj.token || obj.apiToken || obj.access_token || "").trim();
      if (jTok.indexOf("KGAT_") === 0) {
        return {
          ok: true,
          authMethod: "access_token",
          token: jTok,
          username: isValidKaggleUsername(jUser) ? jUser : "",
          authHeader: `Bearer ${jTok}`,
          rawToStore: jTok,
        };
      }
      if (jUser && jTok) {
        const b64 = encodeBase64Utf8(`${jUser}:${jTok}`);
        return {
          ok: true,
          authMethod: "kaggle_json",
          token: jTok,
          username: jUser,
          authHeader: `Basic ${b64}`,
          rawToStore: JSON.stringify({ username: jUser, key: jTok }),
        };
      }
      return {
        ok: false,
        authMethod: "none",
        token: "",
        username: "",
        authHeader: "",
        rawToStore: "",
        error: "JSON kaggle.json musi zawierać pola `username` i `key` (lub `KGAT_...`).",
      };
    } catch {
      return {
        ok: false,
        authMethod: "none",
        token: "",
        username: "",
        authHeader: "",
        rawToStore: "",
        error: "Niepoprawny format JSON pliku kaggle.json.",
      };
    }
  }

  // 2) Token KGAT_... (goły, `Bearer KGAT_...` lub `KAGGLE_API_TOKEN=KGAT_...`)
  const kgatMatch = /(KGAT_[A-Za-z0-9_-]{8,})/.exec(trimmed);
  const envUserMatch = /KAGGLE_USERNAME\s*[:=]\s*["']?([A-Za-z0-9_.-]+)["']?/i.exec(trimmed);
  const resolvedUser = (envUserMatch && envUserMatch[1]) || cleanFallbackUser;

  if (kgatMatch && kgatMatch[1]) {
    const tok = kgatMatch[1].trim();
    return {
      ok: true,
      authMethod: "access_token",
      token: tok,
      username: isValidKaggleUsername(resolvedUser) ? resolvedUser : "",
      authHeader: `Bearer ${tok}`,
      rawToStore: tok,
    };
  }

  // 3) Zmienne środowiskowe `KAGGLE_USERNAME` + `KAGGLE_KEY`
  const envKeyMatch = /KAGGLE_KEY\s*[:=]\s*["']?([^\s"']+)["']?/i.exec(trimmed);
  if (envUserMatch && envUserMatch[1] && envKeyMatch && envKeyMatch[1]) {
    const u = envUserMatch[1].trim();
    const k = envKeyMatch[1].trim();
    const b64 = encodeBase64Utf8(`${u}:${k}`);
    return {
      ok: true,
      authMethod: "kaggle_json",
      token: k,
      username: u,
      authHeader: `Basic ${b64}`,
      rawToStore: JSON.stringify({ username: u, key: k }),
    };
  }

  // 4) Para `username:legacy_key` (z wyłączeniem URL)
  if (!/^https?:/i.test(trimmed)) {
    const colonIdx = trimmed.indexOf(":");
    if (colonIdx > 0 && trimmed.indexOf("\n") < 0) {
      const u = trimmed.slice(0, colonIdx).trim();
      const k = trimmed.slice(colonIdx + 1).trim();
      if (isValidKaggleUsername(u) && k.length >= 12) {
        if (k.indexOf("KGAT_") === 0) {
          return {
            ok: true,
            authMethod: "access_token",
            token: k,
            username: u,
            authHeader: `Bearer ${k}`,
            rawToStore: k,
          };
        }
        const b64 = encodeBase64Utf8(`${u}:${k}`);
        return {
          ok: true,
          authMethod: "kaggle_json",
          token: k,
          username: u,
          authHeader: `Basic ${b64}`,
          rawToStore: JSON.stringify({ username: u, key: k }),
        };
      }
    }
  }

  // 5) Goły klucz legacy, gdy `username` jest znany
  if (isValidKaggleUsername(cleanFallbackUser) && /^[A-Za-z0-9_-]{16,}$/.test(trimmed)) {
    const b64 = encodeBase64Utf8(`${cleanFallbackUser}:${trimmed}`);
    return {
      ok: true,
      authMethod: "kaggle_json",
      token: trimmed,
      username: cleanFallbackUser,
      authHeader: `Basic ${b64}`,
      rawToStore: JSON.stringify({ username: cleanFallbackUser, key: trimmed }),
    };
  }

  return {
    ok: false,
    authMethod: "none",
    token: "",
    username: isValidKaggleUsername(cleanFallbackUser) ? cleanFallbackUser : "",
    authHeader: "",
    rawToStore: "",
    error: cleanFallbackUser
      ? "Nie rozpoznano klucza Kaggle — wklej `KGAT_...` lub zawartość `kaggle.json`."
      : "Wklej token `KGAT_...`, plik `kaggle.json` albo `username:klucz`.",
  };
}

/** Tłumaczy błędy REST API Kaggle na jasne komunikaty PL (szczególnie wymóg weryfikacji SMS pod GPU/Internet). */
export function diagnoseKaggleApiError(rawError: string, httpStatus?: number): KaggleErrorDiagnosis {
  const safe = redactKaggleSecrets(String(rawError || "")).trim();
  const lower = safe.toLowerCase();

  const mentionsPhone =
    /phone|sms|verify your account|phone verification|verified phone|verification required|cannot use gpu|enablegpu|enable_internet|internet requires/i.test(
      lower,
    ) ||
    (httpStatus === 403 && /(gpu|accelerator|t4|internet|verify|quota)/i.test(lower));

  if (mentionsPhone) {
    return {
      messagePl:
        "Konto Kaggle wymaga jednorazowej weryfikacji numeru telefonu (SMS) na https://www.kaggle.com/settings, aby odblokować darmowe GPU T4×2 (32 GB VRAM) oraz dostęp do Internetu w kernelach.",
      phoneVerificationRequired: true,
      authInvalid: false,
      rateLimited: false,
    };
  }

  if (
    httpStatus === 401 ||
    /401|unauthenticated|unauthorized|invalid credentials|authentication required|bad credentials/i.test(lower)
  ) {
    return {
      messagePl:
        "Token lub klucz Kaggle jest nieprawidłowy albo wygasł (401). Wygeneruj nowy token KGAT_… w https://www.kaggle.com/settings (API) i wklej go 1 kliknięciem.",
      phoneVerificationRequired: false,
      authInvalid: true,
      rateLimited: false,
    };
  }

  if (httpStatus === 429 || /\b429\b|too many requests|rate.?limit/i.test(lower)) {
    return {
      messagePl: "Limit częstotliwości zapytań API Kaggle (429). Odczekaj chwilę przed kolejnym żądaniem.",
      phoneVerificationRequired: false,
      authInvalid: false,
      rateLimited: true,
    };
  }

  if (httpStatus === 403) {
    return {
      messagePl:
        "Brak uprawnień po stronie Kaggle (403). Jeśli uruchamiasz GPU T4×2 lub Internet, upewnij się, że konto ma zweryfikowany numer telefonu SMS w Ustawieniach Kaggle.",
      phoneVerificationRequired: true,
      authInvalid: false,
      rateLimited: false,
    };
  }

  if (httpStatus === 409) {
    return {
      messagePl: safe || "Konflikt sluga lub nazwy kernela na Kaggle (409).",
      phoneVerificationRequired: false,
      authInvalid: false,
      rateLimited: false,
    };
  }

  return {
    messagePl: safe || (httpStatus ? `Błąd Kaggle API HTTP ${httpStatus}.` : "Błąd połączenia z API Kaggle."),
    phoneVerificationRequired: false,
    authInvalid: false,
    rateLimited: false,
  };
}

function parseJsonResponse(data: unknown): unknown {
  if (typeof data === "string") {
    const t = data.trim();
    if (!t) return null;
    try {
      return JSON.parse(t);
    } catch {
      return t;
    }
  }
  return data;
}

function extractApiErrorMessage(data: unknown, fallbackStatus: number): string {
  if (typeof data === "string") return data.trim() || `HTTP ${fallbackStatus}`;
  if (data && typeof data === "object") {
    const obj = data as Record<string, unknown>;
    const msg = obj.message || obj.error || obj.failureMessage || obj.detail || obj.title;
    if (typeof msg === "string" && msg.trim()) return msg.trim();
  }
  return fallbackStatus >= 400 ? `HTTP ${fallbackStatus}` : "";
}

async function kaggleHttpCall(options: {
  pathOrUrl: string;
  method?: "GET" | "POST";
  creds?: ParsedKaggleCredentials;
  body?: unknown;
  responseType?: "json" | "text";
  timeoutMs?: number;
}): Promise<{ status: number; data: unknown; rawText: string }> {
  const url = /^https:\/\//i.test(options.pathOrUrl)
    ? options.pathOrUrl
    : `${KAGGLE_REST_API_BASE}${options.pathOrUrl}`;
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (options.creds?.authHeader) {
    headers.Authorization = options.creds.authHeader;
  }
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const transport: KaggleHttpTransport =
    customHttpTransportForTests ||
    ((opts: HttpOptions) => CapacitorHttp.request(opts));

  const timeout = Math.max(5_000, options.timeoutMs ?? 30_000);
  const resp = await transport({
    url,
    method: options.method || "GET",
    headers,
    ...(options.body !== undefined ? { data: options.body } : {}),
    connectTimeout: timeout,
    readTimeout: timeout,
    responseType: options.responseType || "json",
  });

  const parsed = parseJsonResponse(resp.data);
  const rawText = typeof resp.data === "string" ? resp.data : JSON.stringify(resp.data ?? "");
  return { status: Number(resp.status || 0), data: parsed, rawText };
}

function extractUsernameFromKernelList(payload: unknown): string {
  const list = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object" && Array.isArray((payload as Record<string, unknown>).kernels)
      ? ((payload as Record<string, unknown>).kernels as unknown[])
      : [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const ref = typeof rec.ref === "string" ? rec.ref.trim() : "";
    if (ref.indexOf("/") > 0) {
      const owner = ref.split("/")[0].trim();
      if (isValidKaggleUsername(owner)) return owner;
    }
    const author = String(rec.author || rec.ownerRef || rec.userName || "").trim();
    if (isValidKaggleUsername(author) && author.indexOf(" ") < 0) return author;
  }
  return "";
}

function normalizeKernelStatusValue(rawStatus: unknown): KaggleDirectJobStatusResult["status"] {
  const raw = String(rawStatus || "").toLowerCase();
  if (raw.indexOf("complete") >= 0) return "complete";
  if (raw.indexOf("running") >= 0) return "running";
  if (raw.indexOf("queued") >= 0 || raw.indexOf("pending") >= 0) return "queued";
  if (raw.indexOf("cancel") >= 0) return "cancelled";
  if (raw.indexOf("error") >= 0 || raw.indexOf("fail") >= 0) return "error";
  return "unknown";
}

/** Sprawdza status tokenu bezpośrednio przez Kaggle REST API v1 i wykrywa `username` (w tym przez oauth2/introspect). */
export async function kaggleDirectStatusAndDetectUsername(
  creds: ParsedKaggleCredentials,
): Promise<KaggleDirectStatusResult> {
  if (!creds.ok || !creds.authHeader) {
    return {
      ok: false,
      installed: true,
      authenticated: false,
      authMethod: "none",
      username: creds.username || "",
      version: "kaggle-rest-v1 (CapacitorHttp)",
      error: creds.error || "Brak poświadczeń Kaggle.",
    };
  }

  let username = creds.username || "";
  try {
    const res = await kaggleHttpCall({
      pathOrUrl: "/kernels/list?mine=true&pageSize=5",
      method: "GET",
      creds,
      timeoutMs: 20_000,
    });

    if (res.status < 200 || res.status >= 300) {
      const rawErr = extractApiErrorMessage(res.data, res.status);
      const diag = diagnoseKaggleApiError(rawErr, res.status);
      return {
        ok: false,
        installed: true,
        authenticated: false,
        authMethod: creds.authMethod,
        username,
        phoneVerificationRequired: diag.phoneVerificationRequired,
        version: "kaggle-rest-v1 (CapacitorHttp)",
        error: diag.messagePl,
      };
    }

    const listArr = Array.isArray(res.data)
      ? res.data
      : res.data && typeof res.data === "object" && Array.isArray((res.data as Record<string, unknown>).kernels)
        ? ((res.data as Record<string, unknown>).kernels as unknown[])
        : [];

    if (!username) {
      username = extractUsernameFromKernelList(res.data);
    }

    // Dla świeżego konta z 0 notebooków próbujemy introspekcję tokenu OAuth/KGAT_
    if (!username && creds.authMethod === "access_token") {
      try {
        const intro = await kaggleHttpCall({
          pathOrUrl: "/oauth2/introspect",
          method: "POST",
          creds,
          body: { token: creds.token },
          timeoutMs: 12_000,
        });
        if (intro.status >= 200 && intro.status < 300 && intro.data && typeof intro.data === "object") {
          const obj = intro.data as Record<string, unknown>;
          const candidate = String(obj.username || obj.user_name || obj.userName || obj.sub || "").trim();
          if (isValidKaggleUsername(candidate)) {
            username = candidate;
          }
        }
      } catch {
        /* introspect opcjonalny */
      }
    }

    return {
      ok: true,
      installed: true,
      authenticated: true,
      authMethod: creds.authMethod,
      username,
      needsUsernameHint: !username,
      kernelsCount: listArr.length,
      version: "kaggle-rest-v1 (CapacitorHttp)",
      error: "",
    };
  } catch (e) {
    const rawMsg = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      installed: true,
      authenticated: false,
      authMethod: creds.authMethod,
      username,
      version: "kaggle-rest-v1 (CapacitorHttp)",
      error: redactKaggleSecrets(`Błąd połączenia z www.kaggle.com: ${rawMsg}`),
    };
  }
}

/** Wysyła prywatny kernel skryptowy na Kaggle GPU T4×2 (`POST /api/v1/kernels/push`). */
export async function kaggleDirectPushJob(
  creds: ParsedKaggleCredentials,
  spec: KaggleDirectPushSpec,
): Promise<KaggleDirectPushResult> {
  if (!creds.ok || !creds.authHeader) {
    return {
      ok: false,
      kernelSlug: spec.id,
      error: creds.error || "Brak ważnych poświadczeń Kaggle.",
    };
  }

  const slug = String(spec.id || "").trim();
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(slug)) {
    return {
      ok: false,
      kernelSlug: slug,
      error: "Nieprawidłowy identyfikator kernela Kaggle (wymagany format `username/kernel-slug`).",
    };
  }

  const enableGpu = spec.enableGpu !== false;
  const bodyPayload: Record<string, unknown> = {
    slug,
    newTitle: String(spec.title || slug.split("/")[1] || "jarvis-batch").trim().slice(0, 80),
    text: String(spec.code || "").trim(),
    language: "python",
    kernelType: "script",
    isPrivate: spec.isPrivate !== false,
    enableGpu,
    enableTpu: false,
    enableInternet: spec.enableInternet !== false,
    ...(enableGpu ? { machineShape: String(spec.machineShape || "NvidiaTeslaT4") } : {}),
    datasetDataSources: Array.isArray(spec.datasetSources) ? spec.datasetSources.map(String) : [],
    competitionDataSources: [],
    kernelDataSources: Array.isArray(spec.kernelSources) ? spec.kernelSources.map(String) : [],
    modelDataSources: Array.isArray(spec.modelSources) ? spec.modelSources.map(String) : [],
    categoryIds: [],
  };

  try {
    const res = await kaggleHttpCall({
      pathOrUrl: "/kernels/push",
      method: "POST",
      creds,
      body: bodyPayload,
      timeoutMs: 35_000,
    });

    const dataObj = res.data && typeof res.data === "object" ? (res.data as Record<string, unknown>) : null;
    const payloadError = dataObj && (dataObj.hasError === true || (typeof dataObj.error === "string" && dataObj.error.trim()))
      ? String(dataObj.error || dataObj.message || "Błąd uruchomienia kernela Kaggle.")
      : "";

    if (res.status < 200 || res.status >= 300 || payloadError) {
      const rawErr = payloadError || extractApiErrorMessage(res.data, res.status);
      const diag = diagnoseKaggleApiError(rawErr, res.status);
      return {
        ok: false,
        kernelSlug: slug,
        phoneVerificationRequired: diag.phoneVerificationRequired,
        error: diag.messagePl,
      };
    }

    const returnedSlug = typeof dataObj?.ref === "string" && dataObj.ref.trim() ? dataObj.ref.trim() : slug;
    const returnedUrl =
      typeof dataObj?.url === "string" && dataObj.url.trim()
        ? dataObj.url.trim()
        : `https://www.kaggle.com/code/${returnedSlug}`;
    const versionNumber = typeof dataObj?.versionNumber === "number" ? dataObj.versionNumber : undefined;

    return {
      ok: true,
      kernelSlug: returnedSlug,
      url: returnedUrl,
      versionNumber,
      error: "",
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      kernelSlug: slug,
      error: redactKaggleSecrets(`Nie udało się wysłać zadania do Kaggle API: ${msg}`),
    };
  }
}

/** Odczytuje status wykonania kernela (`GET /api/v1/kernels/status?userName=...&kernelSlug=...`). */
export async function kaggleDirectGetJobStatus(
  creds: ParsedKaggleCredentials,
  kernelSlug: string,
): Promise<KaggleDirectJobStatusResult> {
  if (!creds.ok || !creds.authHeader) {
    return {
      ok: false,
      kernelSlug,
      status: "unknown",
      error: creds.error || "Brak poświadczeń Kaggle.",
    };
  }
  const parts = String(kernelSlug || "").trim().split("/");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return {
      ok: false,
      kernelSlug,
      status: "unknown",
      error: "Nieprawidłowy slug kernela Kaggle (`username/slug`).",
    };
  }
  const [userName, slug] = parts;
  try {
    const res = await kaggleHttpCall({
      pathOrUrl: `/kernels/status?userName=${encodeURIComponent(userName)}&kernelSlug=${encodeURIComponent(slug)}`,
      method: "GET",
      creds,
      timeoutMs: 25_000,
    });
    if (res.status < 200 || res.status >= 300) {
      const diag = diagnoseKaggleApiError(extractApiErrorMessage(res.data, res.status), res.status);
      return {
        ok: false,
        kernelSlug,
        status: "unknown",
        phoneVerificationRequired: diag.phoneVerificationRequired,
        error: diag.messagePl,
      };
    }
    const obj = (res.data && typeof res.data === "object" ? res.data : {}) as Record<string, unknown>;
    const status = normalizeKernelStatusValue(obj.status);
    const rawFailure = typeof obj.failureMessage === "string" ? obj.failureMessage.trim() : "";
    const diag = rawFailure ? diagnoseKaggleApiError(rawFailure, res.status) : null;
    return {
      ok: true,
      kernelSlug,
      status,
      ...(rawFailure ? { failureMessage: diag?.messagePl || redactKaggleSecrets(rawFailure) } : {}),
      ...(diag?.phoneVerificationRequired ? { phoneVerificationRequired: true } : {}),
      error: "",
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      kernelSlug,
      status: "unknown",
      error: redactKaggleSecrets(`Błąd odczytu statusu Kaggle: ${msg}`),
    };
  }
}

/** Pobiera listę artefaktów i log (`GET /api/v1/kernels/output`) oraz zawartość `jarvis_checkpoint.json` / `jarvis_result.json`. */
export async function kaggleDirectGetJobOutput(
  creds: ParsedKaggleCredentials,
  kernelSlug: string,
): Promise<KaggleDirectOutputResult> {
  if (!creds.ok || !creds.authHeader) {
    return {
      ok: false,
      kernelSlug,
      files: [],
      fileEntries: [],
      error: creds.error || "Brak poświadczeń Kaggle.",
    };
  }
  const parts = String(kernelSlug || "").trim().split("/");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return {
      ok: false,
      kernelSlug,
      files: [],
      fileEntries: [],
      error: "Nieprawidłowy slug kernela Kaggle (`username/slug`).",
    };
  }
  const [userName, slug] = parts;
  try {
    const res = await kaggleHttpCall({
      pathOrUrl: `/kernels/output?userName=${encodeURIComponent(userName)}&kernelSlug=${encodeURIComponent(slug)}`,
      method: "GET",
      creds,
      timeoutMs: 30_000,
    });
    if (res.status < 200 || res.status >= 300) {
      const diag = diagnoseKaggleApiError(extractApiErrorMessage(res.data, res.status), res.status);
      return {
        ok: false,
        kernelSlug,
        files: [],
        fileEntries: [],
        error: diag.messagePl,
      };
    }

    const obj = (res.data && typeof res.data === "object" ? res.data : {}) as Record<string, unknown>;
    const rawFiles = Array.isArray(obj.files) ? obj.files : [];
    const fileEntries: Array<{ fileName: string; url: string }> = [];
    for (const f of rawFiles) {
      if (!f || typeof f !== "object") continue;
      const rec = f as Record<string, unknown>;
      const fileName = String(rec.fileName || rec.name || "").trim();
      const url = String(rec.url || "").trim();
      if (fileName) {
        fileEntries.push({ fileName, url });
      }
    }
    const files = fileEntries.map((x) => x.fileName);
    const logText = typeof obj.log === "string" ? redactKaggleSecrets(obj.log) : undefined;

    let checkpoint: Record<string, unknown> | undefined;
    let result: Record<string, unknown> | undefined;

    for (const entry of fileEntries) {
      const lower = entry.fileName.toLowerCase();
      if (!/^https:\/\//i.test(entry.url)) continue;
      if (lower.endsWith("jarvis_checkpoint.json") || lower.endsWith("jarvis_result.json")) {
        try {
          const dl = await kaggleHttpCall({
            pathOrUrl: entry.url,
            method: "GET",
            timeoutMs: 20_000,
          });
          if (dl.status >= 200 && dl.status < 300 && dl.data && typeof dl.data === "object") {
            if (lower.endsWith("jarvis_checkpoint.json")) {
              checkpoint = dl.data as Record<string, unknown>;
            } else {
              result = dl.data as Record<string, unknown>;
            }
          }
        } catch {
          /* best-effort podgląd JSON */
        }
      }
    }

    return {
      ok: true,
      kernelSlug,
      files,
      fileEntries,
      ...(logText ? { log: logText } : {}),
      ...(checkpoint ? { checkpoint } : {}),
      ...(result ? { result } : {}),
      error: "",
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      kernelSlug,
      files: [],
      fileEntries: [],
      error: redactKaggleSecrets(`Błąd pobierania wyników Kaggle: ${msg}`),
    };
  }
}
