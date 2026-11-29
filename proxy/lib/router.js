// === proxy/lib/router.js — główny router żądań HTTP Workera JARVIS BFF ===
import { corsFor, json } from "./auth.js";
import { handleIntegrationRoute } from "./integrations.js";
import { handleLicenseAdminRoute } from "./licenseAdmin.js";
import { handleProviderRoute } from "./providers.js";

function withCors(res, req, env) {
  if (!res) return res;
  const cors = corsFor(req, env);
  const out = new Headers(res.headers);
  for (const [k, v] of Object.entries(cors)) out.set(k, v);
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out });
}

export async function routeRequest(req, env) {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsFor(req, env) });
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/$/, "");

  try {
    if (path === "" || path === "/v1/health") {
      return withCors(json(200, {
        ok: true,
        service: "jarvis-bff",
        kv: !!env.JARVIS_KV,
        features: {
          modal: !!env.MODAL_BRAIN_URL,
          modalVoice: !!env.MODAL_VOICE_URL,
          search: !!env.TAVILY_API_KEY,
          embed: !!env.GEMINI_API_KEY,
          google: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
        },
      }), req, env);
    }

    const integrationRes = await handleIntegrationRoute(path, url, req, env);
    if (integrationRes) return withCors(integrationRes, req, env);

    const licenseRes = await handleLicenseAdminRoute(path, req, env);
    if (licenseRes) return withCors(licenseRes, req, env);

    const providerRes = await handleProviderRoute(path, url, req, env);
    if (providerRes) return withCors(providerRes, req, env);

    return withCors(json(404, { error: "Nieznana trasa." }), req, env);
  } catch (e) {
    console.error("[worker]", e);
    return withCors(json(500, { error: "Wewnętrzny błąd serwera." }), req, env);
  }
}
