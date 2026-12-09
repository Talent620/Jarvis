/**
 * JARVIS DUAL-CORTEX — Dwutorowy Most Androida (WebSocket Peer RPC + Natywne USB/Wireless ADB).
 * Zero powłoki (execFile-only), ścisła redakcja pól haseł [PASSWORD_BLOCKED] i klasyfikacja RiskGuard.
 */
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import { redactSecrets } from "../config.mjs";

const execFileAsync = promisify(execFile);

const PASSWORD_MARKER = "[PASSWORD_BLOCKED]";
const ANDROID_APP_PACKAGES = {
  whatsapp: "com.whatsapp",
  telegram: "org.telegram.messenger",
  signal: "org.thoughtcrime.securesms",
  chrome: "com.android.chrome",
  youtube: "com.google.android.youtube",
  spotify: "com.spotify.music",
  maps: "com.google.android.apps.maps",
  mapy: "com.google.android.apps.maps",
  settings: "com.android.settings",
  ustawienia: "com.android.settings",
  messages: "com.google.android.apps.messaging",
  sms: "com.google.android.apps.messaging",
  wiadomosci: "com.google.android.apps.messaging",
  gmail: "com.google.android.gm",
  phone: "com.google.android.dialer",
  telefon: "com.google.android.dialer",
  camera: "com.android.camera2",
  aparat: "com.android.camera2",
};

const SAFE_ADB_SERIAL_RE = /^[a-zA-Z0-9._:-]{1,64}$/;

function defaultRun(cmd, args = [], opts = {}) {
  return execFileAsync(cmd, args, {
    timeout: opts.timeoutMs || 5000,
    env: opts.env || process.env,
    encoding: "utf8",
    maxBuffer: 2 * 1024 * 1024,
    windowsHide: true,
    ...(opts.signal ? { signal: opts.signal } : {}),
  })
    .then((res) => ({ ok: true, code: 0, stdout: String(res.stdout || ""), stderr: String(res.stderr || "") }))
    .catch((err) => ({
      ok: false,
      code: typeof err?.code === "number" ? err.code : 1,
      stdout: String(err?.stdout || ""),
      stderr: String(err?.stderr || err?.message || ""),
    }));
}

function decodeXmlEntities(str) {
  return String(str || "")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function readXmlAttr(attrs, name) {
  const m = attrs.match(new RegExp(`\\b${name}="([^"]*)"`));
  return m ? decodeXmlEntities(m[1]) : "";
}

/**
 * Pure: parsuj zrzut XML z Android `uiautomator dump` do kompaktowej listy `[id] Role "Label" (x,y)`
 * z bezwzględnym maskowaniem pól haseł jako [PASSWORD_BLOCKED].
 */
export function parseAndroidUiAutomatorXml(xmlString, maxNodes = 80) {
  const xml = String(xmlString || "");
  if (!xml.includes("<node")) return { elements: [], compactTree: "", packageName: "" };

  const nodeRe = /<node\s+([^>]+?)\/?>/g;
  const elements = [];
  let topPackage = "";
  let m;
  let id = 0;

  while ((m = nodeRe.exec(xml)) !== null && elements.length < maxNodes) {
    const attrs = m[1];
    const pkg = readXmlAttr(attrs, "package");
    if (!topPackage && pkg) topPackage = pkg;

    const text = readXmlAttr(attrs, "text").trim();
    const desc = readXmlAttr(attrs, "content-desc").trim();
    const cls = readXmlAttr(attrs, "class");
    const isPassword = readXmlAttr(attrs, "password") === "true" || /Password/i.test(cls);
    const clickable = readXmlAttr(attrs, "clickable") === "true";
    const bounds = readXmlAttr(attrs, "bounds");

    const bm = bounds.match(/\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/);
    if (!bm) continue;
    const x1 = Number(bm[1]);
    const y1 = Number(bm[2]);
    const x2 = Number(bm[3]);
    const y2 = Number(bm[4]);
    const cx = Math.round((x1 + x2) / 2);
    const cy = Math.round((y1 + y2) / 2);

    const rawLabel = text || desc;
    if (!rawLabel && !clickable && !isPassword) continue;

    id += 1;
    const role = (cls.split(".").pop() || "View").replace(/Compat$/, "");
    const safeLabel = isPassword
      ? PASSWORD_MARKER
      : rawLabel.replace(/[\r\n]+/g, " ").replace(/"/g, "'").slice(0, 80);

    elements.push({
      id,
      role,
      label: safeLabel,
      x: cx,
      y: cy,
      isPassword,
      clickable,
      packageName: pkg,
    });
  }

  const compactTree = elements
    .map((el) => `[${el.id}] ${el.role} "${el.label}" (${el.x},${el.y})`)
    .join("\n");

  return { elements, compactTree, packageName: topPackage };
}

export function createAndroidBridge(deps = {}) {
  const env = deps.env || process.env;
  const run = deps.run || defaultRun;
  const adbBin = deps.adbBin || "adb";

  const peers = new Map(); // peerId -> { peerId, role, sessionId, deviceName, batteryPct, activeApp, activeUrl, compactTree, clipboard, connectedAt, updatedAt, sendFn }
  const pendingRpc = new Map(); // requestId -> { resolve, reject, timer }

  function registerPeer(peerId, meta = {}, sendFn) {
    const id = String(peerId || "").trim();
    if (!id) return null;
    const record = {
      peerId: id,
      role: String(meta.role || "mobile-pwa"),
      sessionId: String(meta.sessionId || ""),
      deviceName: redactSecrets(String(meta.deviceName || "Android Phone")).slice(0, 64),
      capabilities: Array.isArray(meta.capabilities) ? meta.capabilities.slice(0, 12) : [],
      batteryPct: typeof meta.batteryPct === "number" ? meta.batteryPct : null,
      activeApp: redactSecrets(String(meta.activeApp || "")).slice(0, 80),
      activeUrl: String(meta.activeUrl || "").slice(0, 500),
      compactTree: redactSecrets(String(meta.compactTree || "")).slice(0, 6000),
      clipboard: redactSecrets(String(meta.clipboard || "")).slice(0, 2000),
      connectedAt: Date.now(),
      updatedAt: Date.now(),
      sendFn: typeof sendFn === "function" ? sendFn : null,
    };
    peers.set(id, record);
    return record;
  }

  function unregisterPeer(peerId) {
    peers.delete(String(peerId || ""));
  }

  function updatePeerState(peerId, patch = {}) {
    const existing = peers.get(String(peerId || ""));
    if (!existing) return null;
    if (typeof patch.batteryPct === "number") existing.batteryPct = patch.batteryPct;
    if (typeof patch.activeApp === "string") existing.activeApp = redactSecrets(patch.activeApp).slice(0, 80);
    if (typeof patch.activeUrl === "string") existing.activeUrl = patch.activeUrl.slice(0, 500);
    if (typeof patch.compactTree === "string") existing.compactTree = redactSecrets(patch.compactTree).slice(0, 6000);
    if (typeof patch.clipboard === "string") existing.clipboard = redactSecrets(patch.clipboard).slice(0, 2000);
    if (typeof patch.deviceName === "string") existing.deviceName = redactSecrets(patch.deviceName).slice(0, 64);
    existing.updatedAt = Date.now();
    return existing;
  }

  function resolvePeerRpc(requestId, payload) {
    const pending = pendingRpc.get(String(requestId || ""));
    if (!pending) return false;
    clearTimeout(pending.timer);
    pendingRpc.delete(String(requestId));
    pending.resolve(payload);
    return true;
  }

  function pickActivePhonePeer(preferredSessionId = "") {
    const phonePeers = Array.from(peers.values()).filter((p) => p.role === "android-apk" || p.role === "mobile-pwa" || p.role === "android");
    if (!phonePeers.length) return null;
    if (preferredSessionId) {
      const exact = phonePeers.find((p) => p.sessionId === preferredSessionId);
      if (exact) return exact;
    }
    const apk = phonePeers.find((p) => p.role === "android-apk");
    return apk || phonePeers[phonePeers.length - 1];
  }

  async function callPeerRpc(action, args = {}, { sessionId = "", timeoutMs = 6000, signal } = {}) {
    const peer = pickActivePhonePeer(sessionId);
    if (!peer || !peer.sendFn) {
      return { ok: false, error: "Brak aktywnego połączenia telefonu przez WebSocket Live." };
    }
    const requestId = `rpc_${crypto.randomBytes(8).toString("hex")}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pendingRpc.delete(requestId);
        resolve({ ok: false, requestId, error: `Timeout RPC telefonu dla akcji ${action}.` });
      }, timeoutMs);

      const onAbort = () => {
        clearTimeout(timer);
        pendingRpc.delete(requestId);
        resolve({ ok: false, aborted: true, requestId, error: "Akcja telefonu przerwana." });
      };
      if (signal) {
        if (signal.aborted) {
          onAbort();
          return;
        }
        signal.addEventListener("abort", onAbort, { once: true });
      }

      pendingRpc.set(requestId, {
        timer,
        resolve: (data) => {
          if (signal) signal.removeEventListener("abort", onAbort);
          resolve(data);
        },
        reject: () => {},
      });

      try {
        peer.sendFn({ type: "peer_rpc_request", requestId, action, args });
      } catch (err) {
        clearTimeout(timer);
        pendingRpc.delete(requestId);
        resolve({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    });
  }

  async function listAdbDevices({ signal } = {}) {
    const r = await run(adbBin, ["devices", "-l"], { env, timeoutMs: 2500, signal });
    if (!r.ok) return { ok: false, devices: [] };
    const devices = [];
    for (const line of r.stdout.split(/\r?\n/).slice(1)) {
      const t = line.trim();
      if (!t) continue;
      const parts = t.split(/\s+/);
      const serial = parts[0];
      const state = parts[1] || "unknown";
      if (!SAFE_ADB_SERIAL_RE.test(serial) || state !== "device") continue;
      const modelMatch = t.match(/\bmodel:([^\s]+)/);
      devices.push({
        serial,
        state,
        model: modelMatch ? modelMatch[1].replace(/_/g, " ") : serial,
        transport: serial.includes(":") ? "wireless-adb" : "usb-adb",
      });
    }
    return { ok: true, devices };
  }

  async function pickAdbSerial(preferredSerial, { signal } = {}) {
    if (preferredSerial && SAFE_ADB_SERIAL_RE.test(preferredSerial)) return preferredSerial;
    const listed = await listAdbDevices({ signal });
    return listed.devices[0]?.serial || null;
  }

  async function adbGetUiTree(serial, { signal } = {}) {
    const dev = await pickAdbSerial(serial, { signal });
    if (!dev) return { ok: false, channel: "android-adb", error: "Brak podłączonego urządzenia ADB. [kanał: android-adb — dotyczy wyłącznie telefonu Android, nie pulpitu Ubuntu]" };
    const dump = await run(adbBin, ["-s", dev, "exec-out", "sh", "-c", "uiautomator dump /dev/tty 2>/dev/null || (uiautomator dump /sdcard/window_dump.xml >/dev/null 2>&1 && cat /sdcard/window_dump.xml)"], {
      env,
      timeoutMs: 5000,
      signal,
    });
    if (!dump.ok || !dump.stdout.includes("<node")) {
      return { ok: false, channel: "android-adb", serial: dev, error: "Nie udało się odczytać drzewa UI przez ADB. [kanał: android-adb — dotyczy wyłącznie telefonu Android]" };
    }
    const parsed = parseAndroidUiAutomatorXml(dump.stdout);
    return { ok: true, channel: "android-adb", serial: dev, ...parsed };
  }

  async function adbLaunchApp(appName, { serial, signal } = {}) {
    const dev = await pickAdbSerial(serial, { signal });
    if (!dev) return { ok: false, channel: "android-adb", error: "Brak podłączonego urządzenia ADB. [kanał: android-adb — dotyczy wyłącznie telefonu Android, nie pulpitu Ubuntu]" };
    const key = String(appName || "").trim().toLowerCase();
    const pkg = ANDROID_APP_PACKAGES[key] || (key.includes(".") ? key : "");
    if (!pkg || !/^[a-zA-Z0-9._-]+$/.test(pkg)) {
      return { ok: false, channel: "android-adb", error: `Nieznana aplikacja Androida: ${appName}` };
    }
    const r = await run(adbBin, ["-s", dev, "shell", "monkey", "-p", pkg, "-c", "android.intent.category.LAUNCHER", "1"], {
      env,
      timeoutMs: 4000,
      signal,
    });
    return { ok: r.ok, channel: "android-adb", serial: dev, app: appName, packageName: pkg, backend: "adb" };
  }

  async function adbOpenUrl(url, { serial, signal } = {}) {
    const dev = await pickAdbSerial(serial, { signal });
    if (!dev) return { ok: false, channel: "android-adb", error: "Brak podłączonego urządzenia ADB. [kanał: android-adb — dotyczy wyłącznie telefonu Android]" };
    const cleanUrl = String(url || "").trim();
    if (!/^(?:https?|whatsapp):\/\/\S+$/i.test(cleanUrl)) {
      return { ok: false, channel: "android-adb", error: "Niedozwolony schemat URI dla ADB." };
    }
    const r = await run(adbBin, ["-s", dev, "shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", cleanUrl], {
      env,
      timeoutMs: 4000,
      signal,
    });
    return { ok: r.ok, channel: "android-adb", serial: dev, url: cleanUrl, backend: "adb" };
  }

  async function adbTap(x, y, { serial, signal } = {}) {
    const dev = await pickAdbSerial(serial, { signal });
    if (!dev) return { ok: false, channel: "android-adb", error: "Brak podłączonego urządzenia ADB. [kanał: android-adb — dotyczy wyłącznie telefonu Android]" };
    const px = Math.round(Number(x));
    const py = Math.round(Number(y));
    if (!Number.isFinite(px) || !Number.isFinite(py) || px < 0 || py < 0) {
      return { ok: false, channel: "android-adb", error: "Nieprawidłowe współrzędne tapnięcia Android." };
    }
    const r = await run(adbBin, ["-s", dev, "shell", "input", "tap", String(px), String(py)], { env, timeoutMs: 3000, signal });
    return { ok: r.ok, channel: "android-adb", serial: dev, x: px, y: py, backend: "adb" };
  }

  async function adbPushFile(localFilePath, { serial, signal } = {}) {
    const dev = await pickAdbSerial(serial, { signal });
    if (!dev) return { ok: false, channel: "android-adb", error: "Brak podłączonego urządzenia ADB. [kanał: android-adb — dotyczy wyłącznie telefonu Android]" };
    const base = path.basename(String(localFilePath || "")).replace(/[^a-zA-Z0-9._-]/g, "_");
    const dest = `/sdcard/Download/${base}`;
    const r = await run(adbBin, ["-s", dev, "push", localFilePath, dest], { env, timeoutMs: 12_000, signal });
    return { ok: r.ok, channel: "android-adb", serial: dev, remotePath: dest, backend: "adb" };
  }

  async function getAndroidSnapshot({ includeAdb = true, signal } = {}) {
    const peer = pickActivePhonePeer();
    const adb = includeAdb ? await listAdbDevices({ signal }) : { ok: false, devices: [] };
    return {
      connected: Boolean(peer || adb.devices.length > 0),
      transport: peer ? "ws-peer" : adb.devices.length > 0 ? adb.devices[0].transport : "offline",
      peer: peer
        ? {
            peerId: peer.peerId,
            role: peer.role,
            deviceName: peer.deviceName,
            batteryPct: peer.batteryPct,
            activeApp: peer.activeApp,
            activeUrl: peer.activeUrl,
            hasUiTree: Boolean(peer.compactTree),
            clipboardPreview: peer.clipboard.slice(0, 120),
            updatedAt: peer.updatedAt,
          }
        : null,
      adbDevices: adb.devices,
    };
  }

  async function deliverHandoffToAndroid(item, { sessionId = "", signal } = {}) {
    const peer = pickActivePhonePeer(sessionId);
    const deliveries = [];

    if (peer && peer.sendFn) {
      try {
        peer.sendFn({
          type: "cortex_handoff_received",
          item: {
            id: item.id,
            kind: item.kind,
            title: item.title || "",
            value: item.value,
            dropUrl: item.dropUrl || "",
            at: item.at,
          },
        });
        deliveries.push({ ok: true, via: "ws-peer", peerId: peer.peerId });
      } catch (err) {
        deliveries.push({ ok: false, via: "ws-peer", error: err instanceof Error ? err.message : String(err) });
      }
      if (item.kind === "url" && peer.role === "android-apk") {
        const rpc = await callPeerRpc("open_url", { url: item.value }, { sessionId, timeoutMs: 4000, signal });
        if (rpc.ok) deliveries.push({ ok: true, via: "peer-rpc-open-url" });
      }
    }

    if (item.kind === "url") {
      const adbRes = await adbOpenUrl(item.value, { signal });
      if (adbRes.ok) deliveries.push({ ok: true, via: "adb-open-url", serial: adbRes.serial });
    } else if (item.filePath) {
      const pushRes = await adbPushFile(item.filePath, { signal });
      if (pushRes.ok) deliveries.push({ ok: true, via: "adb-push", remotePath: pushRes.remotePath });
    }

    const ok = deliveries.some((d) => d.ok);
    return {
      ok,
      delivered: ok,
      deliveries,
      dropUrl: item.dropUrl || "",
    };
  }

  async function launchAndroidApp(appName, { sessionId = "", signal } = {}) {
    const peer = pickActivePhonePeer(sessionId);
    if (peer && peer.role === "android-apk") {
      const rpc = await callPeerRpc("open_app", { app: appName }, { sessionId, timeoutMs: 4500, signal });
      if (rpc.ok) return { ok: true, channel: "android-ws", backend: "ws-peer-rpc", app: appName, detail: rpc };
    }
    const adbRes = await adbLaunchApp(appName, { signal });
    if (adbRes.ok) return adbRes;
    return { ok: false, channel: "android-adb", error: `Nie można uruchomić „${appName}” na telefonie Android — połącz telefon APK przez LAN/Tailscale lub włącz ADB.` };
  }

  function prepareMessagingAction({ platform = "whatsapp", recipient = "", message = "" }) {
    const cleanPlat = String(platform || "whatsapp").toLowerCase();
    const cleanRec = redactSecrets(String(recipient || "").trim()).slice(0, 80);
    const cleanMsg = redactSecrets(String(message || "").trim()).slice(0, 1000);
    if (!cleanMsg) {
      return { ok: false, error: "Podaj treść wiadomości do wysłania." };
    }
    const deepLink =
      cleanPlat === "whatsapp"
        ? `whatsapp://send?text=${encodeURIComponent(cleanMsg)}`
        : "";
    return {
      ok: true,
      requiresConfirmation: true,
      risk: "high",
      platform: cleanPlat,
      recipient: cleanRec || "aktywna rozmowa",
      message: cleanMsg,
      deepLink,
      summary: `Wysłanie wiadomości (${cleanPlat}${cleanRec ? ` do ${cleanRec}` : ""}): „${cleanMsg}”`,
    };
  }

  async function executeConfirmedMessaging(plan, { sessionId = "", signal } = {}) {
    const peer = pickActivePhonePeer(sessionId);
    if (peer && peer.role === "android-apk") {
      if (plan.platform === "sms" && plan.recipient && plan.recipient !== "aktywna rozmowa") {
        const res = await callPeerRpc("send_sms", { contact: plan.recipient, message: plan.message }, { sessionId, timeoutMs: 7000, signal });
        if (res.ok) return { ok: true, backend: "android-apk-sms", detail: res };
      }
      if (plan.deepLink) {
        const res = await callPeerRpc("open_url", { url: plan.deepLink }, { sessionId, timeoutMs: 5000, signal });
        if (res.ok) return { ok: true, backend: "android-apk-deeplink", detail: res };
      }
    }
    if (plan.deepLink) {
      const adbRes = await adbOpenUrl(plan.deepLink, { signal });
      if (adbRes.ok) return { ok: true, backend: "adb-deeplink", serial: adbRes.serial };
    }
    return {
      ok: false,
      error: "Brak aktywnego połączenia telefonu APK lub ADB do otwarcia wiadomości — sprawdź parowanie LAN/Tailscale.",
    };
  }

  return {
    registerPeer,
    unregisterPeer,
    updatePeerState,
    resolvePeerRpc,
    pickActivePhonePeer,
    callPeerRpc,
    listAdbDevices,
    adbGetUiTree,
    adbLaunchApp,
    adbOpenUrl,
    adbTap,
    adbPushFile,
    getAndroidSnapshot,
    deliverHandoffToAndroid,
    launchAndroidApp,
    prepareMessagingAction,
    executeConfirmedMessaging,
    listPeers: () => Array.from(peers.values()).map(({ sendFn: _fn, ...rest }) => rest),
  };
}
