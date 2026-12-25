/**
 * JARVIS 7.0 — Prywatny Telegram Bridge (Kanał Dalekiego Zasięgu · Fail-Closed)
 *
 * Pozwala sterować domowym JARVIS-em głosówką/tekstem z telefonu z dowolnego miejsca na świecie,
 * BEZ otwierania portów na routerze (wychodzący long-polling `getUpdates`).
 *
 * Bezpieczeństwo:
 * - Token przechowywany WYŁĄCZNIE w procesie głównym (`~/.config/jarvis/telegram-bridge.json`, mode 0600).
 * - Każdy obcy `chat_id` jest twardo odrzucany (Fail-Closed).
 * - Parowanie wyłącznie jednorazowym 6-znakowym kodem `/pair <KOD>` ważnym 5 minut.
 * - Komenda `/ekran` blokuje wysłanie zrzutu, gdy aktywne okno pasuje do `SENSITIVE_WINDOW_RE` (hasła/bank/Polkit).
 */
const nodeCrypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");

const SENSITIVE_WINDOW_RE = /(password|hasło|haslo|polkit|authentication|uwierzyteln|keyring|ssh-askpass|2fa|otp|bank|ipko|mbank|ing|santander|revolut)/i;

function splitTelegramText(text, maxLen = 3800) {
  const s = String(text || "").trim();
  if (!s) return [];
  if (s.length <= maxLen) return [s];
  const chunks = [];
  let rest = s;
  while (rest.length > maxLen) {
    let cut = rest.lastIndexOf("\n", maxLen);
    if (cut < maxLen * 0.4) cut = rest.lastIndexOf(" ", maxLen);
    if (cut < maxLen * 0.4) cut = maxLen;
    chunks.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) chunks.push(rest);
  return chunks;
}

function maskTokenHint(token) {
  const t = String(token || "").trim();
  if (!t) return "";
  if (t.length <= 10) return "***";
  return `${t.slice(0, 6)}…${t.slice(-4)}`;
}

function readEnvFallback() {
  const out = { token: "", ownerChatId: "" };
  const fromEnv = String(process.env.TELEGRAM_BOT_TOKEN || "").trim();
  const ownerEnv = String(process.env.TELEGRAM_OWNER_CHAT_ID || "").trim();
  if (fromEnv) out.token = fromEnv;
  if (ownerEnv) out.ownerChatId = ownerEnv;
  if (!out.token) {
    try {
      const envPath = path.join(os.homedir(), ".config", "jarvis", ".env");
      if (fs.existsSync(envPath)) {
        const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
        for (const l of lines) {
          const m1 = /^TELEGRAM_BOT_TOKEN\s*=\s*(.+)$/.exec(l.trim());
          if (m1) out.token = m1[1].trim().replace(/^["']|["']$/g, "");
          const m2 = /^TELEGRAM_OWNER_CHAT_ID\s*=\s*(.+)$/.exec(l.trim());
          if (m2) out.ownerChatId = m2[1].trim().replace(/^["']|["']$/g, "");
        }
      }
    } catch {
      /* ignore */
    }
  }
  return out;
}

function createTelegramBridge(opts = {}) {
  const configPath = opts.configPath || path.join(os.homedir(), ".config", "jarvis", "telegram-bridge.json");
  const fetchFn = opts.fetchImpl || (typeof fetch === "function" ? fetch : null);
  const getDocBrain = opts.getDocBrain;
  const getHardwareTier = opts.getHardwareTier;
  const getActiveWindowTitle = opts.getActiveWindowTitle;
  const captureScreenPngBuffer = opts.captureScreenPngBuffer;
  const onIncomingCommand = opts.onIncomingCommand;

  let cfg = { token: "", enabled: false, allowedChatIds: [], forgeNotificationsEnabled: false };
  let pairCode = null; // { code, expiresAt }
  let running = false;
  let pollTimer = null;
  let lastOffset = 0;
  let rejectedCount = 0;
  let processedCount = 0;
  let lastError = "";
  let startedAt = 0;
  let lastForgeState = "";
  let lastForgeNeedsYou = 0;

  function loadConfig() {
    try {
      if (fs.existsSync(configPath)) {
        const raw = JSON.parse(fs.readFileSync(configPath, "utf8"));
        if (raw && typeof raw === "object") {
          cfg = {
            token: String(raw.token || "").trim(),
            enabled: Boolean(raw.enabled),
            allowedChatIds: Array.isArray(raw.allowedChatIds)
              ? raw.allowedChatIds.map((x) => String(x)).filter(Boolean)
              : [],
            forgeNotificationsEnabled: Boolean(raw.forgeNotificationsEnabled),
          };
        }
      }
    } catch {
      /* ignore */
    }
    const envFb = readEnvFallback();
    if (!cfg.token && envFb.token) cfg.token = envFb.token;
    if (envFb.ownerChatId && !cfg.allowedChatIds.includes(envFb.ownerChatId)) {
      cfg.allowedChatIds.push(envFb.ownerChatId);
    }
  }

  function saveConfig() {
    try {
      fs.mkdirSync(path.dirname(configPath), { recursive: true, mode: 0o700 });
      fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2), { mode: 0o600 });
    } catch {
      /* ignore */
    }
  }

  loadConfig();

  function status() {
    const now = Date.now();
    if (pairCode && now >= pairCode.expiresAt) pairCode = null;
    return {
      ok: true,
      configured: Boolean(cfg.token),
      enabled: Boolean(cfg.enabled),
      forgeNotificationsEnabled: Boolean(cfg.forgeNotificationsEnabled),
      running: Boolean(running),
      pairedChatCount: cfg.allowedChatIds.length,
      maskedBotHint: maskTokenHint(cfg.token),
      activePairCode: pairCode ? pairCode.code : null,
      pairCodeExpiresAt: pairCode ? pairCode.expiresAt : null,
      processedCount,
      rejectedCount,
      lastError: lastError || null,
      uptimeSec: startedAt ? Math.round((now - startedAt) / 1000) : 0,
    };
  }

  function configure(input = {}) {
    if (typeof input.token === "string") {
      const clean = input.token.trim();
      if (clean) cfg.token = clean;
    }
    if (input.clearToken === true) {
      cfg.token = "";
      cfg.enabled = false;
    }
    if (typeof input.ownerChatId === "string" && input.ownerChatId.trim()) {
      const cid = input.ownerChatId.trim();
      if (!cfg.allowedChatIds.includes(cid)) cfg.allowedChatIds.push(cid);
    }
    if (typeof input.enabled === "boolean") {
      cfg.enabled = input.enabled;
    }
    if (typeof input.forgeNotificationsEnabled === "boolean") {
      cfg.forgeNotificationsEnabled = input.forgeNotificationsEnabled;
    }
    if (input.clearPaired === true) {
      cfg.allowedChatIds = [];
    }
    saveConfig();
    if (cfg.enabled && cfg.token && !running) {
      start();
    } else if (!cfg.enabled && running) {
      stop();
    }
    return status();
  }

  function generatePairCode() {
    const code = String(nodeCrypto.randomInt(100000, 999999));
    pairCode = { code, expiresAt: Date.now() + 5 * 60_000 };
    return { ok: true, code, expiresAt: pairCode.expiresAt };
  }

  async function tgCall(method, body) {
    if (!cfg.token || !fetchFn) return { ok: false, error: "telegram_not_configured" };
    try {
      const res = await fetchFn(`https://api.telegram.org/bot${cfg.token}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body || {}),
      });
      const json = await res.json().catch(() => ({ ok: false }));
      if (!res.ok || !json.ok) {
        lastError = String((json && json.description) || `HTTP ${res.status}`).slice(0, 140);
        return { ok: false, error: lastError };
      }
      lastError = "";
      return json;
    } catch (e) {
      lastError = String(e && e.message ? e.message : e).slice(0, 140);
      return { ok: false, error: lastError };
    }
  }

  async function sendText(chatId, text) {
    const chunks = splitTelegramText(text, 3800);
    let okAll = true;
    for (let i = 0; i < chunks.length; i++) {
      const r = await tgCall("sendMessage", { chat_id: chatId, text: chunks[i] });
      if (!r || !r.ok) okAll = false;
    }
    return { ok: okAll };
  }

  async function sendPhotoBuffer(chatId, pngBuf, caption) {
    if (!cfg.token || !fetchFn || typeof FormData === "undefined" || typeof Blob === "undefined") {
      return { ok: false, error: "multipart_unavailable" };
    }
    try {
      const fd = new FormData();
      fd.append("chat_id", String(chatId));
      if (caption) fd.append("caption", String(caption).slice(0, 900));
      fd.append("photo", new Blob([pngBuf], { type: "image/png" }), "jarvis-screen.png");
      const res = await fetchFn(`https://api.telegram.org/bot${cfg.token}/sendPhoto`, {
        method: "POST",
        body: fd,
      });
      const json = await res.json().catch(() => ({ ok: false }));
      return { ok: Boolean(res.ok && json.ok), error: json.description };
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e) };
    }
  }

  async function sendOwnerMessage(text) {
    if (!cfg.allowedChatIds.length) return { ok: false, error: "Brak sparowanego telefonu właściciela." };
    let delivered = 0;
    for (const cid of cfg.allowedChatIds) {
      const r = await sendText(cid, text);
      if (r.ok) delivered += 1;
    }
    return { ok: delivered > 0, delivered };
  }

  async function handleIncomingUpdate(update) {
    const msg = update && (update.message || update.edited_message);
    if (!msg || !msg.chat) return { ok: false, ignored: true };
    const chatId = String(msg.chat.id);
    const text = String(msg.text || "").trim();
    if (!text) return { ok: false, ignored: true };

    const pairMatch = /^\/pair\s+(\d{6})$/i.exec(text);
    if (pairMatch) {
      const now = Date.now();
      if (pairCode && now < pairCode.expiresAt) {
        const a = Buffer.from(pairCode.code, "utf8");
        const b = Buffer.from(pairMatch[1], "utf8");
        if (a.length === b.length && nodeCrypto.timingSafeEqual(a, b)) {
          pairCode = null;
          if (!cfg.allowedChatIds.includes(chatId)) cfg.allowedChatIds.push(chatId);
          saveConfig();
          processedCount += 1;
          await sendText(chatId, "✅ Telefon sparowany z Twoim JARVIS-em! Dostępne komendy: /status, /szukaj <fraza>, /ekran, /rada <temat> albo zwykłe pytanie.");
          return { ok: true, action: "paired", chatId };
        }
      }
      rejectedCount += 1;
      await sendText(chatId, "⛔ Nieprawidłowy lub wygasły kod parowania.");
      return { ok: false, action: "pair_rejected", chatId };
    }

    if (!cfg.allowedChatIds.includes(chatId)) {
      rejectedCount += 1;
      return { ok: false, action: "unauthorized", chatId };
    }

    processedCount += 1;
    if (/^\/(start|help)$/i.test(text)) {
      await sendText(
        chatId,
        "⚡ JARVIS Zdalny jest aktywny.\nKomendy:\n• /status — sprzęt, RAM i FTS5\n• /szukaj <fraza> — szukaj w Twoich dokumentach\n• /ekran — bezpieczny zrzut pulpitu\n• /rada <temat> — Rada Nadzorcza Dwóch Głosów\n• dowolny tekst — pytanie do JARVIS-a",
      );
      return { ok: true, action: "help" };
    }

    if (/^\/status$/i.test(text)) {
      const hw = typeof getHardwareTier === "function" ? getHardwareTier() : null;
      const docSt = typeof getDocBrain === "function" ? await getDocBrain().status().catch(() => null) : null;
      const reply = [
        "📡 STATUS JARVIS-a:",
        hw ? `• Sprzęt: ${hw.label} (${hw.summary})` : "• Sprzęt: aktywny",
        hw ? `• Wolny RAM: ${hw.freeRamGb} / ${hw.ramGb} GB` : "",
        docSt ? `• Mózg Plików FTS5: ${docSt.totalDocs || 0} dokumentów` : "",
        `• Obsłużone / odrzucone komendy: ${processedCount} / ${rejectedCount}`,
      ].filter(Boolean).join("\n");
      await sendText(chatId, reply);
      return { ok: true, action: "status", reply };
    }

    const searchMatch = /^\/szukaj\s+(.+)$/i.exec(text);
    if (searchMatch) {
      const q = searchMatch[1].trim();
      if (typeof getDocBrain !== "function") {
        await sendText(chatId, "Mózg Plików FTS5 nie jest dostępny.");
        return { ok: false, action: "search_unavailable" };
      }
      const res = await getDocBrain().search(q, { limit: 6 });
      if (!res.ok || !res.results || !res.results.length) {
        await sendText(chatId, `Brak trafień dla „${q}” (${res.durationMs || 0} ms).`);
        return { ok: true, action: "search_empty" };
      }
      const lines = res.results.map((r, i) => `${i + 1}. ${r.title}\n   „${r.snippet}”`);
      const out = `🔍 Wyniki FTS5 (${res.results.length} w ${res.durationMs || 0} ms):\n${lines.join("\n")}`;
      await sendText(chatId, out);
      return { ok: true, action: "search", count: res.results.length };
    }

    if (/^\/ekran$/i.test(text)) {
      const winTitle = typeof getActiveWindowTitle === "function" ? String((await getActiveWindowTitle().catch(() => "")) || "") : "";
      if (SENSITIVE_WINDOW_RE.test(winTitle)) {
        await sendText(chatId, "🛡 RiskGuard zablokował zrzut ekranu — aktywne okno wygląda na poufne (hasło / bank / Polkit).");
        return { ok: false, action: "screen_blocked" };
      }
      if (typeof captureScreenPngBuffer !== "function") {
        await sendText(chatId, "Zrzut ekranu nie jest dostępny w tej sesji.");
        return { ok: false, action: "screen_unavailable" };
      }
      const buf = await captureScreenPngBuffer().catch(() => null);
      if (!buf || !buf.length) {
        await sendText(chatId, "Nie udało się wykonać zrzutu ekranu.");
        return { ok: false, action: "screen_failed" };
      }
      await sendPhotoBuffer(chatId, buf, `Pulpit (${winTitle || "aktywny ekran"})`);
      return { ok: true, action: "screen_sent" };
    }

    const radaMatch = /^\/rada\s+(.+)$/i.exec(text);
    if (radaMatch) {
      const topic = radaMatch[1].trim().slice(0, 240);
      await sendText(chatId, `🏛 Zwołuję Radę Nadzorczą nad: ${topic}…`);
      if (typeof onIncomingCommand === "function") {
        onIncomingCommand({ type: "boardroom", chatId, topic });
      }
      return { ok: true, action: "boardroom_dispatched", topic };
    }

    const cleanAsk = text.replace(/^\/ask\s+/i, "").trim();
    if (typeof onIncomingCommand === "function") {
      onIncomingCommand({ type: "ask", chatId, text: cleanAsk.slice(0, 1200) });
    }
    return { ok: true, action: "ask_dispatched", text: cleanAsk };
  }

  async function pollOnce() {
    if (!running || !cfg.token || !fetchFn) return;
    const res = await tgCall("getUpdates", { offset: lastOffset, timeout: 15, allowed_updates: ["message"] });
    if (res && res.ok && Array.isArray(res.result)) {
      for (let i = 0; i < res.result.length; i++) {
        const upd = res.result[i];
        if (typeof upd.update_id === "number" && upd.update_id >= lastOffset) {
          lastOffset = upd.update_id + 1;
        }
        await handleIncomingUpdate(upd).catch(() => {});
      }
    }
    if (running) {
      pollTimer = setTimeout(() => {
        void pollOnce();
      }, res && res.ok ? 250 : 4000);
    }
  }

  function start() {
    if (running) return status();
    if (!cfg.token) {
      lastError = "Brak tokenu Telegram Bot API.";
      return status();
    }
    running = true;
    startedAt = Date.now();
    cfg.enabled = true;
    saveConfig();
    pollTimer = setTimeout(() => {
      void pollOnce();
    }, 300);
    return status();
  }

  function stop() {
    running = false;
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
    return status();
  }

  /**
   * Wysyła powiadomienie Forge WYŁĄCZNIE gdy `forgeNotificationsEnabled === true`
   * i WYŁĄCZNIE w 3 sytuacjach: koniec kolejki (`done`), czeka na klik (`needsYou > 0`),
   * albo zadziałał bezpiecznik (`stopped_safe`). Nigdy nie wysyła prywatnych ścieżek ani sekretów.
   */
  async function notifyForgeBeaconTransition(beacon) {
    if (!beacon || typeof beacon !== "object") return { sent: false, reason: "invalid_beacon" };
    if (!cfg.forgeNotificationsEnabled) return { sent: false, reason: "disabled_by_default" };
    const st = String(beacon.state || "");
    const needs = Number(beacon.needsYou?.count || 0);
    const transitionedDone = st === "done" && lastForgeState !== "done";
    const transitionedStoppedSafe = st === "stopped_safe" && lastForgeState !== "stopped_safe";
    const transitionedNeedsYou = needs > 0 && needs > lastForgeNeedsYou;
    lastForgeState = st;
    lastForgeNeedsYou = needs;
    if (!transitionedDone && !transitionedStoppedSafe && !transitionedNeedsYou) {
      return { sent: false, reason: "no_notifiable_transition" };
    }
    const clean = (v) => String(v || "")
      .replace(/\/home\/[^\s"'`]+/g, "<katalog>")
      .replace(/[A-Za-z]:\\[^\s"'`]+/g, "<katalog>")
      .replace(/\b(?:sk-|AIza|gsk_|nvapi-|Bearer\s+)[A-Za-z0-9._-]+/gi, "[REDACTED]");
    let msg = "";
    if (transitionedStoppedSafe) {
      msg = `Forge — zadziałał bezpiecznik: ${clean(beacon.doingPl).slice(0, 180)} (koszt: ${clean(beacon.engine?.costPl || "0,00 zł")}).`;
    } else if (transitionedDone) {
      msg = `Forge — kolejka ukończona (${clean(beacon.counts?.completed ?? 0)} gotowe, ${needs} czeka na Twój klik, koszt: ${clean(beacon.engine?.costPl || "0,00 zł")}).`;
    } else {
      msg = `Forge — ${clean(beacon.needsYou?.reasonPl || "zmiana czeka na Twój klik")} (koszt: ${clean(beacon.engine?.costPl || "0,00 zł")}).`;
    }
    if (!cfg.token || !cfg.allowedChatIds.length) {
      return { sent: false, reason: "no_owner_chat", message: msg };
    }
    await sendOwnerMessage(msg);
    return { sent: true, event: transitionedStoppedSafe ? "stopped_safe" : transitionedDone ? "done" : "needs_you", message: msg };
  }

  return {
    status,
    configure,
    start,
    stop,
    generatePairCode,
    sendOwnerMessage,
    notifyForgeBeaconTransition,
    replyToChat: sendText,
    handleIncomingUpdate,
  };
}

module.exports = {
  createTelegramBridge,
  splitTelegramText,
  maskTokenHint,
  SENSITIVE_WINDOW_RE,
};
