/**
 * JARVIS 7.0 — Mostek Automatyzacji 24/7 (n8n Webhook + Home Assistant REST/MCP z Closed-Loop STATE ACK).
 *
 * Przeznaczony m.in. do stałej współpracy z serwerem Oracle Cloud (`51.170.224.195` / ImPULS Akademia)
 * oraz lokalnym Home Assistantem. Przy braku skonfigurowanego tokenu zwraca uczciwy status `SIMULATED`
 * lub instrukcję konfiguracji — nigdy nie udaje żywego połączenia.
 *
 * 100% ES2019 / Chrome 79 safe — bez lookbehind i bez klas Unicode regex.
 */
import { store } from "./store";

export interface N8nTriggerResult {
  ok: boolean;
  mode: "live" | "unconfigured";
  statusCode?: number;
  url?: string;
  workflow?: string;
  responsePreview?: string;
  error?: string;
}

export interface HomeAssistantEntityState {
  entityId: string;
  state: string;
  friendlyName: string;
  lastChanged?: string;
  simulated?: boolean;
}

export interface HomeAssistantAckResult {
  ok: boolean;
  mode: "live" | "simulated" | "unconfigured";
  entityId: string;
  desiredState: string;
  verifiedState?: string;
  ackConfirmed: boolean;
  latencyMs: number;
  message: string;
}

function normalizeBaseUrl(raw: string): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  return s.replace(/\/+$/, "");
}

function authHeaders(token: string): Record<string, string> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

/** Wywołuje webhook n8n (np. dzienny raport ImPULS, alert płatności, monitoring SSL 24/7). */
export async function triggerN8nWebhook(params: {
  webhookPath: string;
  payload?: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<N8nTriggerResult> {
  const baseUrl = normalizeBaseUrl(store.settings.n8nUrl || "");
  const token = String(store.settings.n8nToken || "").trim();
  const rel = String(params.webhookPath || "jarvis-event").replace(/^\/+/, "");
  if (!baseUrl) {
    return {
      ok: false,
      mode: "unconfigured",
      workflow: rel,
      error: "Brak skonfigurowanego URL n8n (Ustawienia → Połączenia → n8nUrl). Gotowy szablon: docs/integrations/n8n-jarvis-impuls-24x7-workflow.json.",
    };
  }
  const url = `${baseUrl}/webhook/${rel}`;
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), params.timeoutMs || 10_000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify({
        source: "jarvis-7.0",
        at: new Date().toISOString(),
        ...(params.payload || {}),
      }),
      signal: controller?.signal,
    });
    const text = await res.text().catch(() => "");
    return {
      ok: res.ok,
      mode: "live",
      statusCode: res.status,
      url,
      workflow: rel,
      responsePreview: text.slice(0, 320),
      ...(res.ok ? {} : { error: `n8n zwrócił HTTP ${res.status}` }),
    };
  } catch (err) {
    return {
      ok: false,
      mode: "live",
      url,
      workflow: rel,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Sprawdza zdrowie strony ImPULS Akademia na Oracle Cloud (i opcjonalnie zgłasza przez n8n). */
export async function checkImpulsHealth24x7(opts: { notifyN8n?: boolean } = {}): Promise<{
  ok: boolean;
  target: string;
  statusCode?: number;
  latencyMs: number;
  n8nNotified: boolean;
  message: string;
}> {
  const target = "https://impuls-akademia.51.170.224.195.sslip.io";
  const t0 = Date.now();
  let ok = false;
  let statusCode = 0;
  let errText = "";
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), 8000);
  try {
    const res = await fetch(target, { method: "HEAD", signal: controller?.signal });
    statusCode = res.status;
    ok = res.status >= 200 && res.status < 400;
  } catch (err) {
    errText = err instanceof Error ? err.message : String(err);
  } finally {
    clearTimeout(timer);
  }
  const latencyMs = Date.now() - t0;
  let n8nNotified = false;
  if (opts.notifyN8n && store.settings.n8nUrl) {
    const hook = await triggerN8nWebhook({
      webhookPath: "impuls-health-report",
      payload: { target, ok, statusCode, latencyMs, error: errText || undefined },
    });
    n8nNotified = hook.ok;
  }
  return {
    ok,
    target,
    ...(statusCode ? { statusCode } : {}),
    latencyMs,
    n8nNotified,
    message: ok
      ? `ImPULS Akademia działa (HTTP ${statusCode}, ${latencyMs} ms).`
      : `Problem z ImPULS Akademia (${errText || `HTTP ${statusCode}`}, ${latencyMs} ms).`,
  };
}

/** Odczytuje listę stanów encji Home Assistant (albo zwraca jawny stan `SIMULATED`, gdy brak tokenu). */
export async function fetchHomeAssistantStates(filterPrefix = ""): Promise<{
  ok: boolean;
  mode: "live" | "simulated";
  entities: HomeAssistantEntityState[];
  note: string;
}> {
  const baseUrl = normalizeBaseUrl(store.settings.homeAssistantUrl || "");
  const token = String(store.settings.homeAssistantToken || "").trim();
  const prefix = String(filterPrefix || "").trim().toLowerCase();

  if (!baseUrl || !token) {
    const simulated: HomeAssistantEntityState[] = [
      { entityId: "sensor.warsztat_temperatura", state: "21.4", friendlyName: "Warsztat — Temperatura (°C)", simulated: true },
      { entityId: "sensor.warsztat_wilgotnosc", state: "46", friendlyName: "Warsztat — Wilgotność (%)", simulated: true },
      { entityId: "switch.warsztat_wentylator_12v", state: "off", friendlyName: "Wentylator wyciągowy 12 V", simulated: true },
      { entityId: "light.biurko_led", state: "on", friendlyName: "Oświetlenie LED biurka", simulated: true },
    ].filter((e) => !prefix || e.entityId.toLowerCase().startsWith(prefix));
    return {
      ok: true,
      mode: "simulated",
      entities: simulated,
      note: "SIMULATED — podaj homeAssistantUrl i homeAssistantToken w Ustawienia → Połączenia dla prawdziwych encji.",
    };
  }

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), 8000);
  try {
    const res = await fetch(`${baseUrl}/api/states`, {
      method: "GET",
      headers: authHeaders(token),
      signal: controller?.signal,
    });
    if (!res.ok) {
      return { ok: false, mode: "live", entities: [], note: `Home Assistant zwrócił HTTP ${res.status}.` };
    }
    const raw = (await res.json()) as unknown;
    const arr = Array.isArray(raw) ? raw : [];
    const entities: HomeAssistantEntityState[] = arr
      .map((item) => {
        const rec = item as Record<string, unknown>;
        const attrs = (rec.attributes && typeof rec.attributes === "object" ? rec.attributes : {}) as Record<string, unknown>;
        return {
          entityId: String(rec.entity_id || ""),
          state: String(rec.state || "unknown"),
          friendlyName: String(attrs.friendly_name || rec.entity_id || ""),
          lastChanged: rec.last_changed ? String(rec.last_changed) : undefined,
          simulated: false,
        };
      })
      .filter((e) => e.entityId && (!prefix || e.entityId.toLowerCase().startsWith(prefix)));
    return {
      ok: true,
      mode: "live",
      entities,
      note: `Pobrano ${entities.length} rzeczywistych encji z Home Assistant.`,
    };
  } catch (err) {
    return {
      ok: false,
      mode: "live",
      entities: [],
      note: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Wywołuje usługę Home Assistant z wymogiem Closed-Loop STATE ACK (ponowny odczyt stanu po komendzie). */
export async function callHomeAssistantServiceWithAck(params: {
  domain: string;
  service: string;
  entityId: string;
  desiredState: string;
}): Promise<HomeAssistantAckResult> {
  const t0 = Date.now();
  const baseUrl = normalizeBaseUrl(store.settings.homeAssistantUrl || "");
  const token = String(store.settings.homeAssistantToken || "").trim();
  const entityId = String(params.entityId || "").trim();
  const desiredState = String(params.desiredState || "").trim();

  if (!baseUrl || !token) {
    return {
      ok: false,
      mode: "unconfigured",
      entityId,
      desiredState,
      ackConfirmed: false,
      latencyMs: Date.now() - t0,
      message: "Brak konfiguracji Home Assistant (homeAssistantUrl / homeAssistantToken). Nie raportuję zmiany stanu jako wykonanej (zasada Closed-Loop ACK).",
    };
  }

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), 10_000);
  try {
    const cmdRes = await fetch(`${baseUrl}/api/services/${encodeURIComponent(params.domain)}/${encodeURIComponent(params.service)}`, {
      method: "POST",
      headers: authHeaders(token),
      body: JSON.stringify({ entity_id: entityId }),
      signal: controller?.signal,
    });
    if (!cmdRes.ok) {
      return {
        ok: false,
        mode: "live",
        entityId,
        desiredState,
        ackConfirmed: false,
        latencyMs: Date.now() - t0,
        message: `Usługa ${params.domain}.${params.service} zwróciła HTTP ${cmdRes.status}.`,
      };
    }

    const ackRes = await fetch(`${baseUrl}/api/states/${encodeURIComponent(entityId)}`, {
      method: "GET",
      headers: authHeaders(token),
      signal: controller?.signal,
    });
    let verifiedState = "";
    if (ackRes.ok) {
      const data = (await ackRes.json()) as Record<string, unknown>;
      verifiedState = String(data.state || "");
    }
    const ackConfirmed = Boolean(verifiedState && verifiedState.toLowerCase() === desiredState.toLowerCase());
    return {
      ok: ackConfirmed,
      mode: "live",
      entityId,
      desiredState,
      verifiedState: verifiedState || undefined,
      ackConfirmed,
      latencyMs: Date.now() - t0,
      message: ackConfirmed
        ? `Closed-Loop ACK potwierdzony: ${entityId} = ${verifiedState}.`
        : `Wysłano komendę, ale brak potwierdzenia docelowego stanu (${entityId}: oczekiwano ${desiredState}, otrzymano ${verifiedState || "brak"}).`,
    };
  } catch (err) {
    return {
      ok: false,
      mode: "live",
      entityId,
      desiredState,
      ackConfirmed: false,
      latencyMs: Date.now() - t0,
      message: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}
