/**
 * JARVIS 7.0 — Globalny „Pływający Szept” (Alt+Spacja / Ctrl+Shift+Spacja)
 *
 * Ultralekka pigułka pływająca nad każdą aplikacją z:
 * - bezpiecznym podglądem schowka (RiskGuard ukrywa klucze API i sekrety),
 * - natychmiastowym wyszukiwaniem w lokalnym indeksie SQLite FTS5 (< 25 ms),
 * - 1-klik: Zapytaj JARVIS-a / Napraw błąd / Szukaj w plikach / Rada Nadzorcza / Rozmowa Live.
 *
 * Architektura: loopback HTTP na `127.0.0.1:0` z jednorazowym tokenem (timingSafeEqual),
 * `sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, bez rozmycia tła GPU.
 */
const nodeCrypto = require("crypto");
const http = require("http");
const os = require("os");
const path = require("path");

const CLIP_SECRET_RE = /(nvapi-[A-Za-z0-9_-]{8,}|xai-[A-Za-z0-9_-]{8,}|csk-[A-Za-z0-9_-]{8,}|mstrl_[A-Za-z0-9_-]{8,}|AIza[A-Za-z0-9_-]{12,}|ya29\.[A-Za-z0-9._-]{10,}|1\/\/[A-Za-z0-9._-]{10,}|sk-[A-Za-z0-9_-]{14,}|ghp_[A-Za-z0-9]{12,}|-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|eyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.)/;
const CLIP_ERROR_RE = /(Error:|TypeError|ReferenceError|SyntaxError|Traceback|Exception|ERR_[A-Z_]+|exit code [1-9]|FAILED|fatal:)/i;
const CLIP_URL_RE = /^https?:\/\/\S+$/i;
const CLIP_CODE_RE = /(\{\s*\n|function\s+\w+|const\s+\w+\s*=|def\s+\w+\(|import\s+.+from\s+|SELECT\s+.+FROM\s+)/i;

function sanitizeClipboardPreview(rawText, redactFn) {
  const s = String(rawText || "").trim();
  if (!s) return { text: "", kind: "empty", maskedReason: null };
  if (CLIP_SECRET_RE.test(s)) {
    return {
      text: "",
      kind: "secret",
      maskedReason: "Wykryto klucz API / sekret w schowku — ukryto przez RiskGuard.",
    };
  }
  const safe = typeof redactFn === "function" ? String(redactFn(s) || "") : s;
  const trimmed = safe.slice(0, 1600);
  let kind = "text";
  if (CLIP_ERROR_RE.test(trimmed)) kind = "error";
  else if (CLIP_URL_RE.test(trimmed)) kind = "url";
  else if (CLIP_CODE_RE.test(trimmed)) kind = "code";
  return { text: trimmed, kind, maskedReason: null };
}

function isAllowedDocPath(filePath) {
  const resolved = path.resolve(String(filePath || ""));
  const home = os.homedir();
  const allowedRoots = ["Dokumenty", "Documents", "Pobrane", "Downloads", "Pulpit", "Desktop"].map((d) =>
    path.resolve(home, d),
  );
  return allowedRoots.some((r) => resolved === r || resolved.startsWith(r + path.sep));
}

function buildWhisperHtml(token) {
  return `<!doctype html>
<html lang="pl">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>JARVIS · Pływający Szept</title>
<style>
  :root{color-scheme:dark;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
  *{box-sizing:border-box}
  html,body{margin:0;padding:0;background:#070c17;color:#e2e8f0;overflow:hidden;height:100%}
  .shell{height:100%;display:flex;flex-direction:column;border:1px solid rgba(45,212,191,.42);border-radius:14px;background:#091121;padding:12px;gap:10px}
  .top{display:flex;align-items:center;gap:8px;border:1px solid rgba(45,212,191,.35);border-radius:11px;background:#050914;padding:0 10px}
  .spark{color:#2dd4bf;font-weight:800;font-size:15px}
  input{flex:1;height:42px;border:none;outline:none;background:transparent;color:#f8fafc;font-size:14.5px}
  input::placeholder{color:#64748b}
  .esc{font-size:10.5px;color:#94a3b8;border:1px solid rgba(148,163,184,.28);border-radius:6px;padding:2px 6px;cursor:pointer;background:#0d1526}
  .clip{border:1px solid rgba(148,163,184,.22);border-radius:10px;background:#0d1526;padding:7px 10px;font-size:11.5px;display:flex;flex-direction:column;gap:3px}
  .clip.is-err{border-color:rgba(245,158,11,.55);background:rgba(245,158,11,.08)}
  .clip.is-sec{border-color:rgba(239,68,68,.55);background:rgba(239,68,68,.09);color:#fecaca}
  .clip-h{font-weight:700;color:#5eead4;font-size:11px;display:flex;justify-content:space-between}
  .clip.is-err .clip-h{color:#fde68a}
  .clip-b{color:#cbd5e1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-family:monospace;font-size:11px}
  .actions{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}
  .actions2{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}
  .nervous{display:flex;align-items:center;justify-content:space-between;gap:8px;border:1px solid rgba(45,212,191,.28);border-radius:9px;background:#06101f;padding:5px 9px;font-size:11px;color:#cbd5e1}
  .nervous.is-tight{border-color:rgba(245,158,11,.6);color:#fde68a}
  .nervous.is-critical{border-color:rgba(239,68,68,.75);color:#fecaca}
  .nervous .dot{display:inline-block;width:7px;height:7px;border-radius:50%;background:#10b981;margin-right:6px}
  .nervous.is-tight .dot{background:#f59e0b}
  .nervous.is-critical .dot{background:#ef4444}
  .grace{display:none;align-items:center;justify-content:space-between;gap:8px;border:1px solid rgba(245,158,11,.75);border-radius:9px;background:rgba(245,158,11,.12);padding:6px 9px;font-size:11.5px;color:#fde68a}
  .grace.is-on{display:flex}
  .btn{height:36px;border-radius:9px;border:1px solid rgba(148,163,184,.24);background:#0f192d;color:#e2e8f0;font-size:11.5px;font-weight:600;cursor:pointer;padding:0 6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .btn.sm{height:30px;font-size:11px}
  .btn.stop{background:rgba(239,68,68,.24);border-color:rgba(239,68,68,.75);color:#fecaca;height:26px;padding:0 9px;font-size:11px}
  .btn:hover{border-color:#2dd4bf;color:#5eead4}
  .btn.pri{background:linear-gradient(135deg,#0d9488,#0284c7);border-color:#2dd4bf;color:#fff}
  .results{flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:5px;padding-right:2px}
  .res{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 9px;border-radius:8px;border:1px solid rgba(148,163,184,.18);background:#060c18;font-size:11.5px}
  .res-main{min-width:0;flex:1}
  .res-t{font-weight:700;color:#5eead4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .res-s{color:#94a3b8;font-size:10.8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .res-open{border:1px solid rgba(45,212,191,.4);background:rgba(45,212,191,.12);color:#5eead4;border-radius:6px;padding:4px 8px;font-size:11px;font-weight:600;cursor:pointer;flex-shrink:0}
  .foot{font-size:10.5px;color:#64748b;display:flex;justify-content:space-between;align-items:center}
</style>
</head>
<body>
<div class="shell">
  <div class="nervous" id="nervousBar">
    <span id="nervousText"><span class="dot"></span>Łączenie z układem nerwowym…</span>
    <button type="button" class="res-open" id="aHeal" title="Napraw połączenia i zwolnij RAM">↻ Połącz</button>
  </div>
  <div class="grace" id="graceBar">
    <span id="graceText">⏳ Akcja w Oknie Łaski…</span>
    <button type="button" class="btn stop" id="aGraceStop">🛑 Zatrzymaj</button>
  </div>
  <div class="top">
    <span class="spark">⚡</span>
    <input id="q" type="text" placeholder="Zapytaj JARVIS-a, zapamiętaj na zawsze, zapomnij lub szukaj w plikach…" autofocus />
    <button type="button" class="esc" id="escBtn">Esc</button>
  </div>
  <div id="clipBox" style="display:none"></div>
  <div class="actions">
    <button type="button" class="btn pri" id="aAsk">⚡ Zapytaj</button>
    <button type="button" class="btn" id="aFix">🛠 Napraw błąd</button>
    <button type="button" class="btn" id="aFts">🔍 W plikach</button>
    <button type="button" class="btn" id="aBoard">🏛 Rada 2 Głosy</button>
    <button type="button" class="btn" id="aLive">🎙 Live</button>
  </div>
  <div class="actions2">
    <button type="button" class="btn sm" id="aRemForever">🔒 Na zawsze</button>
    <button type="button" class="btn sm" id="aForget">🧹 Zapomnij</button>
    <button type="button" class="btn sm" id="aUndo">⏪ Cofnij</button>
    <button type="button" class="btn sm" id="aSleep">🌙 Sen</button>
    <button type="button" class="btn sm" id="aCloud">☁ Kopia</button>
  </div>
  <div class="results" id="results"></div>
  <div class="foot">
    <span id="status">Gotowy · lokalny indeks FTS5 + JARVIS</span>
    <span>Alt+Shift+J · Ctrl+Shift+Spacja</span>
  </div>
</div>
<script>
(function(){
  var TOK = ${JSON.stringify(token)};
  var qEl = document.getElementById("q");
  var clipBox = document.getElementById("clipBox");
  var resEl = document.getElementById("results");
  var stEl = document.getElementById("status");
  var lastClip = "";

  function api(path, body){
    return fetch(path + "?token=" + encodeURIComponent(TOK), {
      method: body ? "POST" : "GET",
      headers: body ? {"Content-Type":"application/json"} : undefined,
      body: body ? JSON.stringify(body) : undefined
    }).then(function(r){ return r.json().catch(function(){ return {ok:false}; }); });
  }

  function refreshClip(){
    api("/whisper/context").then(function(d){
      if(!d || !d.ok) return;
      var c = d.clip || {};
      lastClip = c.text || "";
      if(c.maskedReason){
        clipBox.style.display = "flex";
        clipBox.className = "clip is-sec";
        clipBox.innerHTML = '<div class="clip-h"><span>🛡 RiskGuard</span><span>Schowek zablokowany</span></div><div class="clip-b"></div>';
        clipBox.querySelector(".clip-b").textContent = c.maskedReason;
      } else if(c.text){
        var labels = { error: "⚠ Wykryto błąd w schowku", code: "💻 Kod ze schowka", url: "🌐 Link ze schowka", text: "📋 Kontekst ze schowka" };
        clipBox.style.display = "flex";
        clipBox.className = "clip" + (c.kind === "error" ? " is-err" : "");
        clipBox.innerHTML = '<div class="clip-h"><span></span><span>' + c.text.length + ' zn.</span></div><div class="clip-b"></div>';
        clipBox.querySelector(".clip-h span").textContent = labels[c.kind] || "📋 Schowek";
        clipBox.querySelector(".clip-b").textContent = c.text.replace(/\\s+/g, " ").slice(0, 140);
      } else {
        clipBox.style.display = "none";
      }
      if(typeof d.totalDocs === "number"){
        stEl.textContent = "Indeks lokalny: " + d.totalDocs + " plików (FTS5 offline)";
      }
      qEl.focus();
      qEl.select();
    }).catch(function(){});
  }

  function sendCmd(action){
    var prompt = (qEl.value || "").trim();
    api("/whisper/cmd", { action: action, prompt: prompt, clipboardText: lastClip }).then(function(){
      qEl.value = "";
    });
  }

  function runSearch(){
    var q = (qEl.value || "").trim();
    if(!q){ stEl.textContent = "Wpisz słowo kluczowe do wyszukania w plikach."; return; }
    stEl.textContent = "Szukam w lokalnym indeksie FTS5…";
    api("/whisper/search", { query: q }).then(function(d){
      resEl.innerHTML = "";
      if(!d || !d.ok){ stEl.textContent = "Błąd wyszukiwania."; return; }
      var items = d.results || [];
      stEl.textContent = "Znaleziono " + items.length + " wyników w " + (d.durationMs || 0) + " ms (offline FTS5)";
      if(!items.length){
        var empty = document.createElement("div");
        empty.className = "res";
        empty.textContent = "Brak dopasowań w ~/Dokumenty, ~/Pobrane i ~/Pulpit.";
        resEl.appendChild(empty);
        return;
      }
      items.forEach(function(it){
        var row = document.createElement("div"); row.className = "res";
        var main = document.createElement("div"); main.className = "res-main";
        var t = document.createElement("div"); t.className = "res-t"; t.textContent = it.title;
        var s = document.createElement("div"); s.className = "res-s"; s.textContent = (it.snippet || it.path);
        main.appendChild(t); main.appendChild(s);
        var btn = document.createElement("button"); btn.type = "button"; btn.className = "res-open"; btn.textContent = "Otwórz";
        btn.addEventListener("click", function(){ api("/whisper/open-file", { path: it.path }); });
        row.appendChild(main); row.appendChild(btn);
        resEl.appendChild(row);
      });
    });
  }

  var searchTimer = null;
  qEl.addEventListener("input", function(){
    clearTimeout(searchTimer);
    if((qEl.value || "").trim().length >= 3){
      searchTimer = setTimeout(runSearch, 200);
    } else {
      resEl.innerHTML = "";
    }
  });
  qEl.addEventListener("keydown", function(e){
    if(e.key === "Escape"){ api("/whisper/hide", {}); }
    else if(e.key === "Enter"){ e.preventDefault(); sendCmd("ask"); }
  });
  function refreshHudState(){
    api("/api/hud-state").then(function(d){
      if(!d || !d.ok) return;
      var nb = document.getElementById("nervousBar");
      var nt = document.getElementById("nervousText");
      var n = d.nervous || null;
      if(n && nb && nt){
        var ram = n.ram || {};
        var svc = n.services || {};
        var lvl = ram.level || "ok";
        nb.className = "nervous" + (lvl === "critical" ? " is-critical" : (lvl === "tight" ? " is-tight" : ""));
        var liveMark = svc.liveVoice && svc.liveVoice.running ? "✓" : "○";
        var olMark = svc.ollama && svc.ollama.running ? "✓" : "○";
        var cloudMark = d.cloudBackup && d.cloudBackup.ok ? "✓" : "—";
        nt.innerHTML = '<span class="dot"></span>';
        nt.appendChild(document.createTextNode("RAM " + (ram.usedPct || 0) + "% (" + (ram.availableMb || 0) + " MB wolne) · Live " + liveMark + " · Ollama " + olMark + " · ☁ " + cloudMark));
      }
      var gb = document.getElementById("graceBar");
      var gt = document.getElementById("graceText");
      var g = d.grace;
      if(gb && gt){
        if(Array.isArray(g) && g.length > 0){
          var it = g[0];
          var secs = Math.max(0, Math.ceil((it.remainingMs || 0) / 1000));
          gb.className = "grace is-on";
          gt.textContent = "⏳ " + (it.label || it.tool || "Akcja") + " za " + secs + " s…";
        } else {
          gb.className = "grace";
        }
      }
    }).catch(function(){});
  }

  document.getElementById("escBtn").addEventListener("click", function(){ api("/whisper/hide", {}); });
  document.getElementById("aAsk").addEventListener("click", function(){ sendCmd("ask"); });
  document.getElementById("aFix").addEventListener("click", function(){ sendCmd("fix_error"); });
  document.getElementById("aFts").addEventListener("click", runSearch);
  document.getElementById("aBoard").addEventListener("click", function(){ sendCmd("boardroom"); });
  document.getElementById("aLive").addEventListener("click", function(){ sendCmd("live"); });
  document.getElementById("aHeal").addEventListener("click", function(){ sendCmd("nervous_heal"); });
  document.getElementById("aGraceStop").addEventListener("click", function(){ sendCmd("grace_cancel"); });
  document.getElementById("aRemForever").addEventListener("click", function(){ sendCmd("remember_forever"); });
  document.getElementById("aForget").addEventListener("click", function(){ sendCmd("forget_memory"); });
  document.getElementById("aUndo").addEventListener("click", function(){ sendCmd("undo_last"); });
  document.getElementById("aSleep").addEventListener("click", function(){ sendCmd("sleep_cycle"); });
  document.getElementById("aCloud").addEventListener("click", function(){ sendCmd("cloud_backup"); });
  window.addEventListener("focus", function(){ refreshClip(); refreshHudState(); });
  refreshClip();
  refreshHudState();
  setInterval(refreshHudState, 2000);
})();
</script>
</body>
</html>`;
}

function readJsonBody(req, maxBytes = 8192) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on("data", (c) => {
      total += c.length;
      if (total > maxBytes) {
        reject(new Error("too_large"));
        try { req.destroy(); } catch { /* ignore */ }
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"));
      } catch {
        reject(new Error("invalid_json"));
      }
    });
    req.on("error", reject);
  });
}

function createWhisperHudServer({ clipboard, shell, getDocBrain, onDispatchCommand, redactSecrets, hideFn, getNervousStatus, getGraceState, getCloudBackupStatus }) {
  const token = nodeCrypto.randomBytes(24).toString("hex");
  let server = null;
  let port = 0;

  function verifyToken(urlObj) {
    const provided = String(urlObj.searchParams.get("token") || "");
    const a = Buffer.from(token, "utf8");
    const b = Buffer.from(provided, "utf8");
    return a.length === b.length && nodeCrypto.timingSafeEqual(a, b);
  }

  function ensureStarted() {
    return new Promise((resolve, reject) => {
      if (server && port > 0) return resolve({ port, token });
      const srv = http.createServer(async (req, res) => {
        const sendJson = (code, obj) => {
          res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
          res.end(JSON.stringify(obj));
        };
        try {
          const urlObj = new URL(req.url || "/", "http://127.0.0.1");
          if (!verifyToken(urlObj)) {
            res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("Forbidden");
            return;
          }
          if (urlObj.pathname === "/whisper" && req.method === "GET") {
            res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
            res.end(buildWhisperHtml(token));
            return;
          }
          if (urlObj.pathname === "/api/hud-state" && req.method === "GET") {
            let nervous = null;
            let grace = [];
            let cloudBackup = null;
            try {
              if (typeof getNervousStatus === "function") nervous = getNervousStatus() || null;
            } catch { /* ignore */ }
            try {
              if (typeof getGraceState === "function") {
                const rawGrace = getGraceState();
                grace = Array.isArray(rawGrace) ? rawGrace : [];
              }
            } catch { /* ignore */ }
            try {
              if (typeof getCloudBackupStatus === "function") cloudBackup = getCloudBackupStatus() || null;
            } catch { /* ignore */ }
            return sendJson(200, { ok: true, nervous, grace, cloudBackup });
          }
          if (urlObj.pathname === "/whisper/context" && req.method === "GET") {
            const rawClip = clipboard && typeof clipboard.readText === "function" ? clipboard.readText() : "";
            const clip = sanitizeClipboardPreview(rawClip, redactSecrets);
            let totalDocs = 0;
            if (typeof getDocBrain === "function") {
              const st = await getDocBrain().status().catch(() => null);
              totalDocs = Number(st && st.totalDocs) || 0;
            }
            return sendJson(200, { ok: true, clip, totalDocs });
          }
          if (urlObj.pathname === "/whisper/search" && req.method === "POST") {
            const body = await readJsonBody(req, 4096).catch(() => null);
            const q = String(body && body.query ? body.query : "").trim();
            if (!q || typeof getDocBrain !== "function") return sendJson(200, { ok: true, results: [], durationMs: 0 });
            const out = await getDocBrain().search(q, { limit: 6 });
            return sendJson(200, out);
          }
          if (urlObj.pathname === "/whisper/open-file" && req.method === "POST") {
            const body = await readJsonBody(req, 4096).catch(() => null);
            const fp = String(body && body.path ? body.path : "");
            if (!isAllowedDocPath(fp)) return sendJson(403, { ok: false, error: "outside_allowed_roots" });
            if (shell && typeof shell.openPath === "function") {
              await shell.openPath(fp);
            }
            if (typeof hideFn === "function") hideFn();
            return sendJson(200, { ok: true });
          }
          if (urlObj.pathname === "/whisper/cmd" && req.method === "POST") {
            const body = await readJsonBody(req, 8192).catch(() => null);
            if (!body) return sendJson(400, { ok: false });
            if (typeof hideFn === "function") hideFn();
            if (typeof onDispatchCommand === "function") {
              onDispatchCommand({
                action: String(body.action || "ask"),
                prompt: String(body.prompt || "").trim().slice(0, 1200),
                clipboardText: String(body.clipboardText || "").trim().slice(0, 1600),
              });
            }
            return sendJson(200, { ok: true });
          }
          if (urlObj.pathname === "/whisper/hide" && req.method === "POST") {
            if (typeof hideFn === "function") hideFn();
            return sendJson(200, { ok: true });
          }
          res.writeHead(404);
          res.end("Not found");
        } catch {
          sendJson(500, { ok: false });
        }
      });
      srv.once("error", reject);
      srv.listen(0, "127.0.0.1", () => {
        const addr = srv.address();
        server = srv;
        port = addr && typeof addr === "object" ? Number(addr.port || 0) : 0;
        resolve({ port, token });
      });
    });
  }

  function destroy() {
    if (server) {
      try { server.close(); } catch { /* ignore */ }
      server = null;
      port = 0;
    }
  }

  return { ensureStarted, destroy, token };
}

function createWhisperHud({ BrowserWindow, screen, clipboard, shell, getDocBrain, onDispatchCommand, redactSecrets, getNervousStatus, getGraceState, getCloudBackupStatus }) {
  let win = null;
  let visible = false;
  let syncedGraceState = [];

  const hide = () => {
    visible = false;
    if (win && !win.isDestroyed()) {
      try { win.hide(); } catch { /* ignore */ }
    }
  };

  const srv = createWhisperHudServer({
    clipboard,
    shell,
    getDocBrain,
    onDispatchCommand,
    redactSecrets,
    hideFn: hide,
    getNervousStatus,
    getCloudBackupStatus,
    getGraceState: () => (Array.isArray(syncedGraceState) && syncedGraceState.length ? syncedGraceState : (typeof getGraceState === "function" ? getGraceState() : [])),
  });

  async function ensureWindow() {
    if (win && !win.isDestroyed()) return win;
    const { port, token } = await srv.ensureStarted();
    const disp = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const wa = disp.workArea || { x: 0, y: 0, width: 1280, height: 720 };
    const w = Math.min(720, Math.max(460, wa.width - 48));
    const h = 446;
    const x = Math.round(wa.x + (wa.width - w) / 2);
    const y = Math.round(wa.y + 84);

    win = new BrowserWindow({
      width: w,
      height: h,
      x,
      y,
      frame: false,
      resizable: false,
      movable: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      show: false,
      backgroundColor: "#070c17",
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    win.on("blur", () => {
      if (visible) hide();
    });
    win.on("closed", () => {
      win = null;
      visible = false;
    });
    await win.loadURL(`http://127.0.0.1:${port}/whisper?token=${encodeURIComponent(token)}`);
    return win;
  }

  async function show() {
    const wObj = await ensureWindow();
    const disp = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const wa = disp.workArea || { x: 0, y: 0, width: 1280, height: 720 };
    const [curW] = wObj.getSize();
    wObj.setPosition(Math.round(wa.x + (wa.width - curW) / 2), Math.round(wa.y + 84));
    visible = true;
    wObj.show();
    wObj.focus();
    return { ok: true, visible: true };
  }

  async function toggle() {
    if (visible && win && !win.isDestroyed()) {
      hide();
      return { ok: true, visible: false };
    }
    return show();
  }

  function status() {
    return { ok: true, visible: Boolean(visible && win && !win.isDestroyed()), created: Boolean(win && !win.isDestroyed()) };
  }

  function destroy() {
    hide();
    if (win && !win.isDestroyed()) {
      try { win.destroy(); } catch { /* ignore */ }
    }
    win = null;
    srv.destroy();
  }

  function setGraceState(items) {
    syncedGraceState = Array.isArray(items) ? items : [];
    return { ok: true, count: syncedGraceState.length };
  }

  return { show, hide, toggle, status, setGraceState, destroy };
}

module.exports = {
  createWhisperHud,
  createWhisperHudServer,
  sanitizeClipboardPreview,
  isAllowedDocPath,
};
