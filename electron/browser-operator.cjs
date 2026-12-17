/* global window, document */
/**
 * JARVIS 7.0 — Playwright Browser Operator (izolowany silnik Electron WebContents)
 *
 * Działa leniwie na żądanie w odizolowanym profilu /tmp/jarvis-browser-op-* z partycją
 * `persist:jarvis-operator` (zero dostępu do prywatnej przeglądarki użytkownika).
 * Używa wyłącznie wbudowanych modułów Node + dynamicznie ładowanego `playwright-core`.
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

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
      this.workDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-browser-op-"));
      const profileDir = path.join(this.workDir, "profile");
      const downloadsDir = path.join(this.workDir, "downloads");
      fs.mkdirSync(profileDir, { recursive: true });
      fs.mkdirSync(downloadsDir, { recursive: true });

      const hostScriptPath = path.join(this.workDir, "pw-browser-host.cjs");
      const hostSource = `
const { app, BrowserWindow, session } = require("electron");
app.setPath("userData", ${JSON.stringify(profileDir)});
let primaryWin = null;
global.__jarvisOpenOperatorTab = async (targetUrl) => {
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
  await win.loadURL(targetUrl || "about:blank");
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

      const cleanEnv = { ...process.env };
      delete cleanEnv.ELECTRON_RUN_AS_NODE;

      this.app = await electronApi.launch({
        executablePath: exe,
        args: [hostScriptPath],
        env: cleanEnv,
        timeout: 20000,
      });

      const firstPage = await this.app.firstWindow({ timeout: 15000 });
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
    const winPromise = this.app.waitForEvent("window", { timeout: 12000 });
    await this.app.evaluate(async (_ctx, targetUrl) => {
      if (typeof global.__jarvisOpenOperatorTab === "function") {
        await global.__jarvisOpenOperatorTab(targetUrl);
      }
    }, url);
    const page = await winPromise;
    await page.waitForLoadState("domcontentloaded", { timeout: 12000 }).catch(() => {});
    const tabId = `tab_${this.nextTabIdx++}`;
    this._attachDiagnostics(tabId, page);
    this.tabs.set(tabId, page);
    this.activeTabId = tabId;
    return { ok: true, tabId, url: page.url(), title: await page.title(), windows: prevCount + 1 };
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
    await loc.fill(String(value ?? ""), { timeout: 8000 });
    return { ok: true, filled: selector };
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

  async downloadResource(tabId, targetUrl) {
    if (!isAllowedHttpUrl(targetUrl)) {
      throw new Error(`BLOCKED_DOWNLOAD_URL: zabroniony adres pobierania (${targetUrl}).`);
    }
    const { page } = this._getPage(tabId);
    const raw = await page.evaluate(async (u) => {
      const resp = await fetch(u);
      const text = await resp.text();
      return { status: resp.status, text: text.slice(0, 512 * 1024) };
    }, targetUrl);
    const downloadsDir = path.join(this.workDir, "downloads");
    fs.mkdirSync(downloadsDir, { recursive: true });
    const fname = `dl_${Date.now()}.txt`;
    const fullPath = path.join(downloadsDir, fname);
    fs.writeFileSync(fullPath, raw.text, "utf8");
    return { ok: raw.status >= 200 && raw.status < 400, path: fullPath, bytes: raw.text.length, status: raw.status };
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

  async shutdown() {
    if (this.app) {
      await this.app.close().catch(() => {});
      this.app = null;
    }
    this.tabs.clear();
    this.diagnostics.clear();
    this.activeTabId = null;
    if (this.workDir && fs.existsSync(this.workDir)) {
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
  if (action === "downloadResource") return await op.downloadResource(payload.tabId, payload.url);
  if (action === "ghostCursorStep") return await op.ghostCursorStep(payload.tabId, payload);
  if (action === "shutdown") return await op.shutdown();
  return { ok: false, error: `Nieznana akcja Browser Operator: ${action}` };
}

module.exports = {
  BrowserOperatorSession,
  getBrowserOperator,
  handleBrowserOpCommand,
  isAllowedHttpUrl,
};
