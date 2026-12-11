"use strict";
// Prawdomówna świadomość przeglądarki: wykrywanie procesów, karty (przez sparowane BrowserBridge)
// i stan generowania Gemini. Każdy wynik ma kontrakt { success, status, result, error, evidence }.
// Nic tu nie czyta treści rozmów — tylko host+ścieżka karty, tytuł i gruby stan (enum).
const { execFile } = require("node:child_process");

const BROWSER_PROCS = [
  { id: "firefox", re: /^(firefox|firefox-bin|firefox-esr)$/i, label: "Firefox" },
  { id: "chrome", re: /^(chrome|google-chrome|google-chrome-stable)$/i, label: "Google Chrome" },
  { id: "chromium", re: /^(chromium|chromium-browser)$/i, label: "Chromium" },
  { id: "brave", re: /^(brave|brave-browser)$/i, label: "Brave" },
  { id: "edge", re: /^(msedge|microsoft-edge|microsoft-edge-stable)$/i, label: "Microsoft Edge" },
  { id: "vivaldi", re: /^(vivaldi|vivaldi-bin|vivaldi-stable)$/i, label: "Vivaldi" },
  { id: "opera", re: /^opera$/i, label: "Opera" },
];

function defaultRun(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 4000, maxBuffer: 1024 * 1024 }, (err, stdout) => {
      if (err) resolve({ ok: false, code: err.code || "ERR", stdout: String(stdout || "") });
      else resolve({ ok: true, stdout: String(stdout || "") });
    });
  });
}

/** Rozpoznaje sesję graficzną: x11 | wayland | unknown (bez udawania). */
function detectSession(env = process.env) {
  const t = String(env.XDG_SESSION_TYPE || "").toLowerCase();
  if (t === "wayland" || (env.WAYLAND_DISPLAY && !env.DISPLAY)) return "wayland";
  if (t === "x11" || env.DISPLAY) return "x11";
  return "unknown";
}

function envelope({ success, status, result = null, error = null, evidence = {} }) {
  return { success: Boolean(success), status, result, error, evidence };
}

/** Uruchomione przeglądarki (tylko nazwy procesów, bez argumentów — argumenty mogą mieć URL/token). */
async function detectBrowsers(run = defaultRun) {
  const r = await run("ps", ["-eo", "comm="]);
  if (!r.ok) {
    return envelope({ success: false, status: "UNAVAILABLE", error: r.code === "ENOENT" ? "err:ps-missing" : `err:${r.code}`, evidence: { source: "ps" } });
  }
  const names = String(r.stdout || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const found = new Map();
  for (const n of names) {
    const hit = BROWSER_PROCS.find((b) => b.re.test(n));
    if (hit) found.set(hit.id, hit.label);
  }
  const browsers = Array.from(found, ([id, label]) => ({ id, label }));
  return envelope({ success: true, status: "SUCCESS", result: { browsers, running: browsers.length > 0 }, evidence: { source: "ps", processesScanned: names.length } });
}

function sanitizeTab(t) {
  let url = "";
  try { const u = new URL(String(t.url || "")); url = u.origin + u.pathname; } catch { url = ""; }
  return { tabId: t.tabId, windowId: t.windowId, active: Boolean(t.active), url, title: String(t.title || "").slice(0, 160) };
}

function isGeminiUrl(url) {
  return /^https:\/\/gemini\.google\.com(\/|$)/.test(String(url || ""));
}

/** Czysta klasyfikacja stanu Gemini z kart i (opcjonalnie) odpowiedzi content-scriptu. */
function classifyGemini({ tabs, domState }) {
  const gem = (tabs || []).filter((t) => isGeminiUrl(t.url));
  if (gem.length === 0) {
    return envelope({ success: true, status: "SUCCESS", result: { open: false, state: "not_open" }, evidence: { tabsChecked: (tabs || []).length } });
  }
  const tab = gem.find((t) => t.active) || gem[0];
  const state = domState && typeof domState.state === "string" ? domState.state : "unknown";
  const evidence = { tabId: tab.tabId, tabTitle: tab.title, geminiTabs: gem.length, responses: domState?.responses ?? null };
  if (state === "generating" || state === "finished" || state === "waiting_for_prompt") {
    return envelope({ success: true, status: "SUCCESS", result: { open: true, state, tabId: tab.tabId }, evidence });
  }
  return envelope({ success: false, status: "UNVERIFIED", result: { open: true, state: "unknown", tabId: tab.tabId }, error: "err:gemini-state-unconfirmed", evidence });
}

const NOT_PAIRED = "Brak autoryzacji: sparuj rozszerzenie JARVIS Bridge (Integracje → przeglądarka). Bez tego nie czytam kart.";

function permissionDenied(extraEvidence = {}) {
  return envelope({ success: false, status: "PERMISSION_REQUIRED", error: "err:browser-not-authorized", result: { detail: NOT_PAIRED }, evidence: extraEvidence });
}

module.exports = { detectBrowsers, detectSession, classifyGemini, sanitizeTab, isGeminiUrl, envelope, permissionDenied, NOT_PAIRED, BROWSER_PROCS };
