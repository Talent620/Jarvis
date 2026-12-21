/* global window, document */
/**
 * JARVIS 7.0 — Playwright Browser Operator (izolowany silnik Electron WebContents)
 *
 * Działa leniwie na żądanie w odizolowanym profilu /tmp/jarvis-browser-op-* z partycją
 * `persist:jarvis-operator` (zero dostępu do prywatnej przeglądarki użytkownika).
 * Używa wyłącznie wbudowanych modułów Node + dynamicznie ładowanego `playwright-core`.
 */
const nodeCrypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const SECRET_ENV_NAME_RE =
  /(?:_API_KEY|_API_KEYS|_SECRET|_TOKEN|_PASSWORD|_PRIVATE_KEY|_PASSWD|^JARVIS_VAULT_|^TELEGRAM_BOT_TOKEN$|^GH_TOKEN$|^GITHUB_TOKEN$)/i;
const SECRET_ENV_VALUE_RE =
  /^(?:nvapi-|gsk_|xai-|csk-|mstrl_|sk-ant-|sk-or-v1-|AIza|tvly-|KGAT_|__jarvis_main_vault__:)/;

function buildSanitizedChildEnv(baseEnv = process.env) {
  const out = {};
  for (const [k, v] of Object.entries(baseEnv || {})) {
    if (v === undefined || v === null) continue;
    if (SECRET_ENV_NAME_RE.test(k)) continue;
    if (SECRET_ENV_VALUE_RE.test(String(v).trim())) continue;
    out[k] = String(v);
  }
  return out;
}

let pwElectronPromise = null;
async function loadPlaywrightElectron() {
  if (!pwElectronPromise) {
    pwElectronPromise = (async () => {
      try {
        const mod = await import("playwright-core");
        return mod._electron;
      } catch {
        const fallback = "/tmp/jarvis-pw/node_modules/playwright-core/index.mjs";
        if (fs.existsSync(fallback)) {
          const mod = await import(pathToFileURL(fallback).href);
          return mod._electron;
        }
        const npxDir = path.join(os.homedir(), ".npm", "_npx");
        if (fs.existsSync(npxDir)) {
          for (const entry of fs.readdirSync(npxDir)) {
            const cand = path.join(npxDir, entry, "node_modules", "playwright-core", "index.mjs");
            if (fs.existsSync(cand)) {
              const mod = await import(pathToFileURL(cand).href);
              return mod._electron;
            }
          }
        }
        throw new Error("Brak playwright-core w node_modules ani w /tmp/jarvis-pw.");
      }
    })();
  }
  return pwElectronPromise;
}

function resolveElectronExecutable() {
  try {
    const e = require("electron");
    if (typeof e === "string" && e.length > 0) return e;
  } catch {
    /* ignore */
  }
  return process.execPath;
}

function isAllowedHttpUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ""));
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    const host = (u.hostname || "").toLowerCase();
    if (host === "169.254.169.254" || host === "metadata.google.internal") return false;
    return true;
  } catch {
    return false;
  }
}

class BrowserOperatorSession {
  constructor() {
    this.app = null;
    this.workDir = null;
    this.tabs = new Map();
    this.activeTabId = null;
    this.nextTabIdx = 1;
    this.diagnostics = new Map();
    this.startingPromise = null;
  }

  async ensureStarted() {
    if (this.app) return this.app;
    if (this.startingPromise) return this.startingPromise;
    this.startingPromise = (async () => {
      const electronApi = await loadPlaywrightElectron();
      const exe = resolveElectronExecutable();
      const isVitest = Boolean(process.env.VITEST);
      this.persistentProfile = !isVitest;
      const ramBase = isVitest && fs.existsSync("/dev/shm") ? "/dev/shm/jarvis-runtime" : os.tmpdir();
      if (isVitest && ramBase === "/dev/shm/jarvis-runtime") {
        fs.mkdirSync(ramBase, { recursive: true, mode: 0o700 });
      }
      this.workDir = isVitest
        ? fs.mkdtempSync(path.join(ramBase, "jarvis-browser-op-"))
        : path.join(os.homedir(), ".config", "jarvis", "operator-browser-profile");
      const profileDir = path.join(this.workDir, "profile");
      const downloadsDir = path.join(this.workDir, "downloads");
      fs.mkdirSync(profileDir, { recursive: true, mode: 0o700 });
      fs.mkdirSync(downloadsDir, { recursive: true, mode: 0o700 });

      const hostScriptPath = path.join(this.workDir, "pw-browser-host.cjs");
const hostSource = `
const { app, BrowserWindow, session } = require("electron");
if (typeof app.disableHardwareAcceleration === "function") app.disableHardwareAcceleration();
app.commandLine.appendSwitch("no-sandbox");
app.commandLine.appendSwitch("disable-gpu");
app.setPath("userData", ${JSON.stringify(profileDir)});
let primaryWin = null;
global.__jarvisOpenOperatorTab = async () => {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    webPreferences: {
      partition: "persist:jarvis-operator",
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      paintWhenInitiallyHidden: true,
    },
  });
  await win.loadURL("about:blank");
  return true;
};
app.whenReady().then(async () => {
  const ses = session.fromPartition("persist:jarvis-operator");
  ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  primaryWin = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    webPreferences: {
      partition: "persist:jarvis-operator",
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      paintWhenInitiallyHidden: true,
    },
  });
  await primaryWin.loadURL("about:blank");
});
app.on("window-all-closed", (e) => e.preventDefault());
`;
      fs.writeFileSync(hostScriptPath, hostSource, "utf8");

      const cleanEnv = buildSanitizedChildEnv(process.env);
      delete cleanEnv.ELECTRON_RUN_AS_NODE;

      this.app = await electronApi.launch({
        executablePath: exe,
        args: [hostScriptPath, "--no-sandbox", "--disable-gpu"],
        env: cleanEnv,
        timeout: 45000,
      });

      const firstPage = await this.app.firstWindow({ timeout: 25000 });
      const tabId = `tab_${this.nextTabIdx++}`;
      this._attachDiagnostics(tabId, firstPage);
      this.tabs.set(tabId, firstPage);
      this.activeTabId = tabId;
      return this.app;
    })();
    try {
      return await this.startingPromise;
    } finally {
      this.startingPromise = null;
    }
  }

  _attachDiagnostics(tabId, page) {
    const diag = { consoleErrors: [], pageErrors: [], failedRequests: [] };
    this.diagnostics.set(tabId, diag);
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        diag.consoleErrors.push(msg.text().slice(0, 300));
      }
    });
    page.on("pageerror", (err) => {
      diag.pageErrors.push(String(err).slice(0, 300));
    });
    page.on("requestfailed", (req) => {
      diag.failedRequests.push(`${req.method()} ${req.url()}`.slice(0, 300));
    });
  }

  _getPage(tabId) {
    const target = tabId || this.activeTabId;
    const page = target ? this.tabs.get(target) : null;
    if (!page) throw new Error(`Brak aktywnej karty Browser Operator (${target || "none"}).`);
    return { tabId: target, page };
  }

  async openTab(url = "about:blank") {
    if (url !== "about:blank" && !isAllowedHttpUrl(url)) {
      throw new Error(`BLOCKED_URL: dozwolone są wyłącznie bezpieczne adresy http/https (${url}).`);
    }
    await this.ensureStarted();
    // Pierwsze wywołanie może reużyć pustą kartę #1
    if (this.tabs.size === 1) {
      const onlyId = Array.from(this.tabs.keys())[0];
      const onlyPage = this.tabs.get(onlyId);
      if (onlyPage && onlyPage.url() === "about:blank" && url !== "about:blank") {
        await onlyPage.goto(url, { waitUntil: "domcontentloaded", timeout: 15000 });
        this.activeTabId = onlyId;
        return { ok: true, tabId: onlyId, url: onlyPage.url(), title: await onlyPage.title() };
      }
    }

    const prevCount = this.app.windows().length;
    const [page] = await Promise.all([
      this.app.waitForEvent("window", { timeout: 15000 }),
      this.app.evaluate(async () => {
        if (typeof global.__jarvisOpenOperatorTab === "function") {
          await global.__jarvisOpenOperatorTab();
        }
      }),
    ]);
    if (url && url !== "about:blank") {
      await page.goto(url, { waitUntil: "domcontentloaded", timeout: 20000 });
    } else {
      await page.waitForLoadState("domcontentloaded", { timeout: 12000 }).catch(() => {});
    }
    const tabId = `tab_${this.nextTabIdx++}`;
    this._attachDiagnostics(tabId, page);
    this.tabs.set(tabId, page);
    this.activeTabId = tabId;
    return { ok: true, tabId, url: page.url(), title: await page.title().catch(() => ""), windows: prevCount + 1 };
  }

  async listTabs() {
    if (!this.app) return { ok: true, activeTabId: null, tabs: [] };
    const out = [];
    for (const [id, page] of this.tabs.entries()) {
      out.push({
        tabId: id,
        active: id === this.activeTabId,
        url: page.url(),
        title: await page.title().catch(() => ""),
      });
    }
    return { ok: true, activeTabId: this.activeTabId, tabs: out };
  }

  async switchTab(tabId) {
    if (!this.tabs.has(tabId)) throw new Error(`Nieznana karta ${tabId}.`);
    this.activeTabId = tabId;
    return { ok: true, activeTabId: tabId };
  }

  async closeTab(tabId) {
    const page = this.tabs.get(tabId);
    if (!page) return { ok: false, error: "Karta nie istnieje." };
    await page.close().catch(() => {});
    this.tabs.delete(tabId);
    this.diagnostics.delete(tabId);
    if (this.activeTabId === tabId) {
      this.activeTabId = this.tabs.size > 0 ? Array.from(this.tabs.keys())[0] : null;
    }
    return { ok: true, activeTabId: this.activeTabId };
  }

  async navigateTab(tabId, url) {
    if (!isAllowedHttpUrl(url)) {
      throw new Error(`BLOCKED_URL: zabroniony schemat lub adres (${url}).`);
    }
    const { page } = this._getPage(tabId);
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 15000 });
    return { ok: true, url: page.url(), title: await page.title() };
  }

  async getAccessibilityTree(tabId) {
    const { page } = this._getPage(tabId);
    const nodes = await page.evaluate(() => {
      function isHidden(el) {
        if (!el || el.nodeType !== 1) return true;
        if (el.getAttribute("aria-hidden") === "true" || el.hasAttribute("hidden")) return true;
        const st = window.getComputedStyle(el);
        if (!st) return false;
        if (st.display === "none" || st.visibility === "hidden" || parseFloat(st.opacity || "1") === 0) return true;
        if (parseFloat(st.fontSize || "12") === 0) return true;
        return false;
      }
      function visibleText(el) {
        if (isHidden(el)) return "";
        let txt = "";
        for (const ch of el.childNodes) {
          if (ch.nodeType === 3) txt += ch.textContent || "";
          else if (ch.nodeType === 1) txt += " " + visibleText(ch);
        }
        return txt.replace(/\s+/g, " ").trim();
      }
      const candidates = Array.from(
        document.querySelectorAll("a,button,input,select,textarea,h1,h2,h3,table,[role]"),
      );
      const result = [];
      for (const el of candidates) {
        if (isHidden(el)) continue;
        const tag = el.tagName.toLowerCase();
        const explicitRole = el.getAttribute("role");
        const inferredRole = explicitRole || (tag === "a" ? "link" : tag === "button" ? "button" : tag === "input" ? "textbox" : tag);
        let label = el.getAttribute("aria-label") || el.getAttribute("placeholder") || "";
        if (!label && el.id) {
          const lbl = document.querySelector(`label[for="${el.id}"]`);
          if (lbl && !isHidden(lbl)) label = visibleText(lbl);
        }
        const text = visibleText(el).slice(0, 120);
        result.push({
          role: inferredRole,
          tag,
          label: (label || text || tag).slice(0, 100),
          text,
          type: el.getAttribute("type") || undefined,
        });
        if (result.length >= 120) break;
      }
      return result;
    });
    return { ok: true, nodes };
  }

  _locatorFor(page, by, selector, exact = false) {
    if (by === "role") {
      const [role, name] = String(selector).split("::");
      return name ? page.getByRole(role.trim(), { name: name.trim(), exact }) : page.getByRole(role.trim());
    }
    if (by === "label") return page.getByLabel(selector, { exact });
    if (by === "placeholder") return page.getByPlaceholder(selector, { exact });
    if (by === "text") return page.getByText(selector, { exact });
    return page.locator(selector);
  }

  async clickSemantic(tabId, by, selector) {
    const { page } = this._getPage(tabId);
    const loc = this._locatorFor(page, by, selector).first();
    await loc.click({ timeout: 8000 });
    return { ok: true, url: page.url(), title: await page.title().catch(() => "") };
  }

  async fillSemantic(tabId, by, selector, value) {
    const { page } = this._getPage(tabId);
    const loc = this._locatorFor(page, by, selector).first();
    const tag = await loc.evaluate((el) => (el.tagName || "").toLowerCase()).catch(() => "");
    if (tag === "select") {
      await loc.selectOption(String(value ?? ""), { timeout: 8000 });
    } else {
      await loc.fill(String(value ?? ""), { timeout: 8000 });
    }
    return { ok: true, filled: selector, tag };
  }

  async extractTables(tabId) {
    const { page } = this._getPage(tabId);
    const tables = await page.evaluate(() => {
      const out = [];
      for (const tbl of Array.from(document.querySelectorAll("table"))) {
        const st = window.getComputedStyle(tbl);
        if (st && (st.display === "none" || st.visibility === "hidden")) continue;
        const headers = Array.from(tbl.querySelectorAll("thead th, tr:first-child th")).map((th) =>
          (th.textContent || "").replace(/\s+/g, " ").trim(),
        );
        const rows = [];
        for (const tr of Array.from(tbl.querySelectorAll("tbody tr, tr"))) {
          const cells = Array.from(tr.querySelectorAll("td")).map((td) =>
            (td.textContent || "").replace(/\s+/g, " ").trim(),
          );
          if (cells.length > 0) rows.push(cells);
        }
        out.push({ headers, rows });
      }
      return out;
    });
    return { ok: true, tables };
  }

  async captureScreenshot(tabId) {
    const { page } = this._getPage(tabId);
    try {
      const buf = await page.screenshot({ type: "png", animations: "disabled", timeout: 4500 });
      return { ok: true, base64Png: buf.toString("base64"), url: page.url() };
    } catch {
      const base64Png = await this.app.evaluate(async ({ BrowserWindow }, targetUrl) => {
        const wins = BrowserWindow.getAllWindows();
        const w = wins.find((win) => win.webContents.getURL() === targetUrl) || wins[0];
        if (!w) return "";
        const img = await w.webContents.capturePage();
        return img.toPNG().toString("base64");
      }, page.url());
      return { ok: Boolean(base64Png), base64Png, url: page.url() };
    }
  }

  async getDiagnostics(tabId) {
    const { tabId: resolved } = this._getPage(tabId);
    return { ok: true, ...(this.diagnostics.get(resolved) || { consoleErrors: [], pageErrors: [], failedRequests: [] }) };
  }

  async getPageContent(tabId) {
    const { page } = this._getPage(tabId);
    const data = await page.evaluate(() => {
      const originHost = window.location.hostname;
      const allLinks = Array.from(document.querySelectorAll("a[href]")).map((a) => ({
        text: (a.textContent || "").replace(/\s+/g, " ").trim().slice(0, 120),
        href: a.href,
      }));
      const links = allLinks.slice(0, 120);
      const externalLinks = allLinks
        .filter((l) => {
          try {
            const u = new URL(l.href);
            return /^https?:$/.test(u.protocol) && u.hostname !== originHost;
          } catch {
            return false;
          }
        })
        .slice(0, 60);
      const text = (document.body?.innerText || "").replace(/\s+/g, " ").trim().slice(0, 40000);
      const html = (document.documentElement?.outerHTML || "").slice(0, 80000);
      const metaUpdated =
        document.querySelector('meta[property="article:modified_time"],meta[name="last-modified"],time')?.getAttribute("datetime") ||
        document.querySelector("time")?.textContent?.trim() ||
        "";
      return {
        url: window.location.href,
        title: document.title,
        text,
        html,
        links,
        externalLinks,
        metaUpdated,
      };
    });
    return { ok: true, ...data };
  }

  async findInPage(tabId, query) {
    const { page } = this._getPage(tabId);
    const q = String(query || "").trim();
    if (!q) return { ok: false, found: false, matches: [] };
    const found = await page.evaluate((needle) => {
      const low = needle.toLowerCase();
      const blocks = Array.from(document.querySelectorAll("section,article,div,p,li,h1,h2,h3,td"));
      const matches = [];
      let firstEl = null;
      for (const el of blocks) {
        const t = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
        if (t && t.toLowerCase().includes(low)) {
          if (!firstEl && el.tagName.toLowerCase() !== "div") firstEl = el;
          matches.push({ tag: el.tagName.toLowerCase(), id: el.id || "", text: t.slice(0, 320) });
          if (matches.length >= 8) break;
        }
      }
      if (firstEl && typeof firstEl.scrollIntoView === "function") firstEl.scrollIntoView({ block: "center" });
      return matches;
    }, q);
    return { ok: true, found: found.length > 0, query: q, matches: found };
  }

  async downloadResource(tabId, targetUrl, opts = {}) {
    if (!isAllowedHttpUrl(targetUrl)) {
      throw new Error(`BLOCKED_DOWNLOAD_URL: zabroniony adres pobierania (${targetUrl}).`);
    }
    const { page } = this._getPage(tabId);
    const raw = await page.evaluate(async (u) => {
      const resp = await fetch(u);
      const buf = await resp.arrayBuffer();
      const bytes = Array.from(new Uint8Array(buf).slice(0, 2 * 1024 * 1024));
      return {
        status: resp.status,
        contentType: resp.headers.get("content-type") || "application/octet-stream",
        disposition: resp.headers.get("content-disposition") || "",
        serverSha256: resp.headers.get("x-content-sha256") || "",
        bytes,
      };
    }, targetUrl);
    const destDir = opts.destDir && path.isAbsolute(String(opts.destDir))
      ? String(opts.destDir)
      : path.join(this.workDir, "downloads");
    fs.mkdirSync(destDir, { recursive: true });
    let safeName = "";
    const dispMatch = /filename\*?=(?:UTF-8''|["']?)([^"';\r\n]+)["']?/i.exec(raw.disposition || "");
    if (dispMatch && dispMatch[1]) safeName = path.basename(decodeURIComponent(dispMatch[1]));
    if (!safeName) safeName = path.basename(new URL(targetUrl).pathname || "") || `dl_${Date.now()}.bin`;
    safeName = safeName.replace(/[^a-zA-Z0-9._-]/g, "_");
    const fullPath = path.join(destDir, safeName);
    const payload = Buffer.from(raw.bytes);
    fs.writeFileSync(fullPath, payload);
    const sha256 = nodeCrypto.createHash("sha256").update(payload).digest("hex");
    return {
      ok: raw.status >= 200 && raw.status < 400,
      path: fullPath,
      fileName: safeName,
      bytes: payload.length,
      mimeType: raw.contentType,
      sha256,
      serverSha256: raw.serverSha256 || undefined,
      status: raw.status,
      executed: false,
    };
  }

  /** Wizualna nakładka kursora w trybie Live Showcase bez naruszania ochrony domen ani prompt injection. */
  async ghostCursorStep(tabId, { label = "Krok JARVIS", x = 180, y = 140, durationMs = 700 } = {}) {
    const step = {
      label: String(label).slice(0, 120),
      x: Math.max(0, Number(x) || 0),
      y: Math.max(0, Number(y) || 0),
      durationMs: Math.min(3000, Math.max(100, Number(durationMs) || 700)),
      ts: new Date().toISOString(),
    };
    if (tabId && this.tabs.has(tabId)) {
      const { page } = this._getPage(tabId);
      await page.evaluate((st) => {
        try {
          let el = document.getElementById("jarvis-ghost-cursor");
          if (!el) {
            el = document.createElement("div");
            el.id = "jarvis-ghost-cursor";
            el.style.cssText =
              "position:fixed;z-index:2147483647;pointer-events:none;padding:4px 8px;border-radius:999px;background:#0ea5e9;color:#fff;font:600 12px/1.2 sans-serif;box-shadow:0 4px 12px rgba(0,0,0,.35);transition:transform 0.25s ease;";
            document.body.appendChild(el);
          }
          el.textContent = "⌖ " + st.label;
          el.style.left = st.x + "px";
          el.style.top = st.y + "px";
        } catch {
          /* ignoruj w stronach bez body */
        }
      }, step);
    }
    return { ok: true, step };
  }

  async openLoginWindow(rawUrl) {
    if (!isAllowedHttpUrl(rawUrl)) {
      return { ok: false, error: "Dozwolone są wyłącznie bezpieczne adresy http/https." };
    }
    const app = await this.ensureStarted();
    await app.evaluate(async ({ BrowserWindow }, targetUrl) => {
      const win = new BrowserWindow({
        width: 1120,
        height: 760,
        show: true,
        title: "JARVIS — Bezpieczne logowanie właściciela (trwała sesja)",
        webPreferences: {
          partition: "persist:jarvis-operator",
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      });
      await win.loadURL(targetUrl);
      win.focus();
      return true;
    }, String(rawUrl));
    return { ok: true, url: String(rawUrl), persistent: Boolean(this.persistentProfile) };
  }

  async shutdown() {
    if (this.app) {
      await this.app.close().catch(() => {});
      this.app = null;
    }
    this.tabs.clear();
    this.diagnostics.clear();
    this.activeTabId = null;
    if (!this.persistentProfile && this.workDir && fs.existsSync(this.workDir)) {
      fs.rmSync(this.workDir, { recursive: true, force: true });
      this.workDir = null;
    }
    return { ok: true };
  }
}

let singleton = null;
function getBrowserOperator() {
  if (!singleton) singleton = new BrowserOperatorSession();
  return singleton;
}

async function handleBrowserOpCommand(payload = {}) {
  const op = getBrowserOperator();
  const action = String(payload.action || "");
  if (action === "openTab") return await op.openTab(payload.url);
  if (action === "open_login_window" || action === "openLoginWindow") return await op.openLoginWindow(payload.url);
  if (action === "listTabs") return await op.listTabs();
  if (action === "switchTab") return await op.switchTab(payload.tabId);
  if (action === "closeTab") return await op.closeTab(payload.tabId);
  if (action === "navigateTab") return await op.navigateTab(payload.tabId, payload.url);
  if (action === "getAccessibilityTree") return await op.getAccessibilityTree(payload.tabId);
  if (action === "clickSemantic") return await op.clickSemantic(payload.tabId, payload.by, payload.selector);
  if (action === "fillSemantic") return await op.fillSemantic(payload.tabId, payload.by, payload.selector, payload.value);
  if (action === "extractTables") return await op.extractTables(payload.tabId);
  if (action === "captureScreenshot") return await op.captureScreenshot(payload.tabId);
  if (action === "getDiagnostics") return await op.getDiagnostics(payload.tabId);
  if (action === "getPageContent") return await op.getPageContent(payload.tabId);
  if (action === "findInPage") return await op.findInPage(payload.tabId, payload.query);
  if (action === "downloadResource") return await op.downloadResource(payload.tabId, payload.url, payload);
  if (action === "ghostCursorStep") return await op.ghostCursorStep(payload.tabId, payload);
  if (action === "applySafeDomSkin") return await applySafeDomSkinOnTab(op, payload.tabId, payload.presetId, payload.context);
  if (action === "shutdown") return await op.shutdown();
  return { ok: false, error: `Nieznana akcja Browser Operator: ${action}` };
}

const SAFE_DOM_SKIN_PRESETS = {
  clean_cockpit: {
    label: "Czysty Kokpit (bez reklam i rozpraszaczy)",
    css: "aside, .ads, .ad-banner, [id*='cookie'], [class*='cookie'], [class*='newsletter'], [class*='popup'] { display: none !important; } body { background: #0a1424 !important; color: #e2e8f0 !important; }",
  },
  workshop_inventory_overlay: {
    label: "Nakładka Magazynu Warsztatu (TME/Mouser/Allegro)",
    css: "body { border-top: 4px solid #2dd4bf !important; }",
  },
  impuls_competitor_hud: {
    label: "HUD Analizy Konkurencji ImPULS",
    css: "body { border-top: 4px solid #38bdf8 !important; }",
  },
};

async function applySafeDomSkinOnTab(op, tabId, presetId, context = {}) {
  const key = String(presetId || "").trim();
  const preset = SAFE_DOM_SKIN_PRESETS[key];
  if (!preset) {
    return {
      ok: false,
      error: `Nieznany preset DOM Skin: ${key}. Dozwolone: ${Object.keys(SAFE_DOM_SKIN_PRESETS).join(", ")}`,
    };
  }
  const tab = tabId ? op.tabs.get(tabId) : null;
  const targetTab = tab || (op.activeTabId ? op.tabs.get(op.activeTabId) : null);
  const page = targetTab && typeof targetTab.addStyleTag === "function" ? targetTab : targetTab && targetTab.page;
  const badgeText = String(context && context.badgeText ? context.badgeText : preset.label).slice(0, 120);
  if (!page) {
    return {
      ok: true,
      simulated: true,
      presetId: key,
      label: preset.label,
      badgeText,
      message: `Preset „${preset.label}” gotowy do nałożenia po otwarciu karty Playwright.`,
    };
  }
  try {
    await page.addStyleTag({ content: preset.css });
    await page.evaluate((txt) => {
      const old = document.getElementById("jarvis-safe-dom-hud");
      if (old) old.remove();
      const el = document.createElement("div");
      el.id = "jarvis-safe-dom-hud";
      el.textContent = "⚡ JARVIS HUD · " + String(txt || "");
      el.style.cssText =
        "position:fixed;bottom:14px;right:14px;z-index:2147483647;background:#07111f;color:#5eead4;" +
        "border:1px solid #2dd4bf;padding:8px 12px;border-radius:10px;font:600 12px system-ui,sans-serif;pointer-events:none;";
      document.body.appendChild(el);
    }, badgeText);
    return { ok: true, simulated: false, presetId: key, label: preset.label, badgeText };
  } catch (err) {
    return { ok: false, error: err && err.message ? err.message : String(err) };
  }
}

module.exports = {
  BrowserOperatorSession,
  getBrowserOperator,
  handleBrowserOpCommand,
  isAllowedHttpUrl,
  SAFE_DOM_SKIN_PRESETS,
  applySafeDomSkinOnTab,
};
