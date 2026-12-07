/**
 * JARVIS DUAL-CORTEX — Wspólna Świadomość Sytuacyjna (Ubuntu + Android Shared World State)
 * oraz Polski Deterministyczny Resolver Deiktyczny („to”, „tutaj”, „ten błąd”, „to drugie okno”).
 */
import crypto from "node:crypto";
import { redactSecrets } from "../config.mjs";

const URL_IN_TEXT_RE = /(https?:\/\/[^\s"'<>)]+)/i;

export function extractContextUrlOrTarget(ubuntuSnap = {}, androidSnap = {}, sharedDrop = []) {
  const clip = String(ubuntuSnap.clipboard || "").trim();
  const clipUrl = clip.match(URL_IN_TEXT_RE)?.[1] || "";

  const activeTitle = String(ubuntuSnap.activeWindow?.title || "").trim();
  const activeUrl = activeTitle.match(URL_IN_TEXT_RE)?.[1] || "";

  const androidUrl = String(androidSnap.peer?.activeUrl || "").trim();
  const androidClip = String(androidSnap.peer?.clipboardPreview || "").trim();
  const latestDrop = Array.isArray(sharedDrop) && sharedDrop.length > 0 ? sharedDrop[0] : null;

  return {
    ubuntuUrl: clipUrl || activeUrl || "",
    ubuntuText: clip || activeTitle || "",
    androidUrl: androidUrl || androidClip.match(URL_IN_TEXT_RE)?.[1] || "",
    androidText: androidClip || String(androidSnap.peer?.activeApp || ""),
    latestDropValue: latestDrop?.value || "",
  };
}

/**
 * Pure: rozpoznaj potoczne polskie polecenie sytuacyjne / deiktyczne między Ubuntu a Androidem.
 * Zwraca null dla zwykłej rozmowy konwersacyjnej lub pytań niebędących akcją OS/telefonu.
 */
export function resolveDeicticIntent(utterance, snapshot = {}, lastExecution = null) {
  const raw = String(utterance || "").trim();
  if (!raw) return null;
  const q = raw.toLowerCase();

  // 1) Natychmiastowy STOP / przerwanie awaryjne
  if (/^(?:stop|stój|stoj|przerwij(?:\s+wszystko)?|zatrzymaj(?:\s+wszystko)?|anuluj\s+akcj[ęe]|awaryjny\s+stop)[!?. ]*$/i.test(raw)) {
    return { kind: "emergency_stop", priority: "critical", raw };
  }

  // 2) Korekta kursu w locie („czekaj, nie to okno, to drugie”, „jednak w Firefoxie”, „nie to, tamto”)
  const wantsSecond = /\b(?:to\s+drugie|tamto(?:\s+drugie)?|nast[ęe]pne|kolejne)\b/i.test(q);
  const windowReject = /\b(?:czekaj|nie\s+to\s+okno|zmie[ńn]\s+okno|nie\s+w\s+tym\s+oknie|jednak\s+w)\b/i.test(q);
  if (windowReject || (wantsSecond && (/\bokn/i.test(q) || lastExecution?.kind === "ubuntu_window_control" || lastExecution?.kind === "course_correction"))) {
    const appSwitchMatch = raw.match(/\bjednak\s+(?:w\s+|na\s+)?([a-zA-Z0-9ążźćśęółńĄŻŹĆŚĘÓŁŃ._-]{2,40})/i);
    const windows = Array.isArray(snapshot?.ubuntu?.openWindows) ? snapshot.ubuntu.openWindows : [];
    const excludedId = lastExecution?.targetWindowId ? String(lastExecution.targetWindowId) : "";
    const secondCandidate = windows.find((w) => String(w.id) !== excludedId && !w.active) || windows.find((w) => String(w.id) !== excludedId) || windows[1] || windows[0] || null;
    return {
      kind: "course_correction",
      mode: appSwitchMatch ? "by_query" : "second_window",
      query: appSwitchMatch ? appSwitchMatch[1] : undefined,
      excludeIds: excludedId ? [excludedId] : [],
      suggestedWindow: secondCandidate,
      raw,
    };
  }

  // 3) „przerzuć to co mam teraz otwarte na kompie na telefon” / „wyślij na Ubuntu / telefon”
  const handoffVerbRe = /(?:^|\s)(?:przerzu[ćc]|wy[śs]lij|prze[śs]lij|wrzu[ćc]|przekaż|przekaz|otw[óo]rz|skopiuj)(?=\s|$)/i;
  const phoneDestIdx = q.search(/\b(?:na\s+telefon|na\s+androida|do\s+telefonu|mi\s+na\s+telefon)\b/i);
  const ubuntuDestIdx = q.search(/\b(?:z\s+telefonu\s+na|na\s+(?:komp(?:a|uter)?|ubuntu|laptop(?:a)?|pulpit))\b/i);
  if (handoffVerbRe.test(q) && (phoneDestIdx >= 0 || ubuntuDestIdx >= 0)) {
    const direction =
      phoneDestIdx >= 0 && (ubuntuDestIdx < 0 || phoneDestIdx > ubuntuDestIdx)
        ? "ubuntu_to_android"
        : "android_to_ubuntu";
    return {
      kind: "cross_device_handoff",
      direction,
      raw,
    };
  }

  // 4) „odpisz mu na WhatsAppie, że zaraz będę” / „napisz na WhatsAppie...”
  const waMatch = raw.match(/\b(?:odpisz|napisz|wy[śs]lij)(?:\s+(?:mu|jej|im))?\s+(?:na|w)\s+(whatsapp(?:ie)?|telegram(?:ie)?)(?:\s+do\s+([^,:]+?))?(?:[:,]?\s*(?:ż|z)e\s+|\s+wiadomo[śs][ćc]\s+)(.+)$/i);
  if (waMatch) {
    const platform = waMatch[1].toLowerCase().startsWith("tele") ? "telegram" : "whatsapp";
    return {
      kind: "android_messaging_reply",
      platform,
      recipient: (waMatch[2] || "").trim(),
      message: (waMatch[3] || "").trim().replace(/[. ]+$/, ""),
      requiresConfirmation: true,
      raw,
    };
  }

  // 5) „zainstaluj to i zrestartuj usługę” / „zrestartuj usługę X” / „sprawdź usługę X”
  const installAndRestart = raw.match(/\bzainstaluj\s+([a-z0-9._+-]{2,48}|to)\s+i\s+(?:zrestartuj|restartuj|uruchom\s+ponownie)\s+us[łl]ug[ęe](?:\s+([a-zA-Z0-9@_.-]{2,64}))?/i);
  if (installAndRestart) {
    const pkg = installAndRestart[1].toLowerCase() === "to" ? "" : installAndRestart[1];
    const svc = installAndRestart[2] || "jarvis-live";
    return {
      kind: "ubuntu_service_control",
      action: "install_and_restart",
      packageName: pkg,
      serviceName: svc,
      requiresConfirmation: true,
      raw,
    };
  }
  const svcMatch = raw.match(/\b(?:zrestartuj|restartuj|uruchom|w[łl][ąa]cz|zatrzymaj|wy[łl][ąa]cz|sprawd[źz])\s+us[łl]ug[ęe]\s+([a-zA-Z0-9@_.-]{2,64})/i);
  if (svcMatch) {
    const verb = raw.toLowerCase();
    const action = verb.includes("zatrzymaj") || verb.includes("wyłącz") || verb.includes("wylacz") ? "stop"
      : verb.includes("sprawdź") || verb.includes("sprawdz") ? "status"
        : verb.includes("uruchom") || verb.includes("włącz") || verb.includes("wlacz") ? "start"
          : "restart";
    return {
      kind: "ubuntu_service_control",
      action,
      serviceName: svcMatch[1],
      requiresConfirmation: false,
      raw,
    };
  }

  // 6) „ogarnij ten błąd co wyskoczył na Ubuntu” / „co za błąd na Ubuntu”
  if (/(?:^|\s)(?:ogarnij|napraw|sprawd[źz]|poka[żz]|co\s+(?:wyskoczy[łl]o|wywali[łl]o|za\s+b[łl][ąa]d))(?=\s|$).*(?:b[łl][ąa]d|error|crash|wyskoczy[łl]|wywali[łl]|ubuntu|komp(?:ie|uterze)?)/i.test(q) && /(?:b[łl][ąa]d|error|crash|ubuntu|us[łl]ug)/i.test(q)) {
    return { kind: "ubuntu_error_triage", raw };
  }

  // 7) „znajdź w plikach ten ostatni projekt i odpal go” / „otwórz ostatni projekt”
  if (/(?:^|\s)(?:znajd[źz]|otw[óo]rz|odpal|uruchom)(?=\s|$).*\b(?:ostatni(?:\s+edytowany)?\s+projekt|ten\s+ostatni\s+projekt)\b/i.test(q)) {
    return { kind: "ubuntu_project_launch", target: "latest", raw };
  }

  // 8) Okna i popup-y Ubuntu: „przełącz na okno Firefox”, „pierwsze okno”, „zamknij to okienko”
  const idxWinMatch = q.match(/\b(?:prze[łl][ąa]cz(?:\s+si[ęe])?\s+(?:na|do)|aktywuj|poka[żz])\s+(?:(pierwsz|drug|trzec|czwart)[aey]?\s+okn|okno\s+(\d+)|okno\s+([a-zA-Z0-9._-]{2,40}))/i);
  if (idxWinMatch) {
    const ordinalMap = { pierwsz: 1, drug: 2, trzec: 3, czwart: 4 };
    const targetQuery = idxWinMatch[3] || idxWinMatch[2] || ordinalMap[(idxWinMatch[1] || "").toLowerCase()] || 1;
    return { kind: "ubuntu_window_control", action: "focus", query: targetQuery, raw };
  }
  if (/\b(?:poka[żz]|wylistuj|jakie\s+mam)\s+(?:otwarte\s+)?okna\b/i.test(q)) {
    return { kind: "ubuntu_window_control", action: "list", raw };
  }
  if (
    /^(?:potwierdzam|potwierd[źz]|akcept(?:uj[ęe]?)?|zaakceptuj|zatwierd[źz](?:am)?|zgadzam\s+si[ęe])$/.test(q.replace(/[!?.,;:]+/g, " ").trim()) ||
    /\b(?:kliknij|naci[śs]nij|wci[śs]nij)\s+(?:akcept(?:uj)?|potwierd[źz]|zezw[óo]l|zatwierd[źz]|tak|ok)\b/i.test(q) ||
    /\b(?:potwierd[źz](?:am)?|zaakceptuj|akceptuj)\s+(?:to\s+)?(?:okn[oa]|okienk[oa]|ten\s+komunikat)\b/i.test(q)
  ) {
    return { kind: "ubuntu_window_control", action: "accept_popup", raw };
  }
  if (/\b(?:zamknij|kliknij\s+ok\s+w)\s+(?:to\s+)?(?:wyskakuj[ąa]ce\s+)?okienk[oa]\b/i.test(q)) {
    return { kind: "ubuntu_window_control", action: "dismiss_popup", raw };
  }

  // 9) Audio / Słuchawki / Media Ubuntu
  if (/\b(?:prze[łl][ąa]cz\s+(?:d[źz]wi[ęe]k|audio)\s+na\s+s[łl]uchawki|pod[łl][ąa]cz\s+s[łl]uchawki)\b/i.test(q)) {
    return { kind: "ubuntu_audio_control", action: "switch-headset", raw };
  }
  if (/\b(?:wycisz\s+mikrofon|w[łl][ąa]cz\s+mikrofon|odcisz\s+mikrofon|g[łl]o[śs]niej\s+na\s+ubuntu|ciszej\s+na\s+ubuntu|wycisz\s+ubuntu|odcisz\s+ubuntu)\b/i.test(q)) {
    const action = q.includes("wycisz mikrofon") ? "mic-mute"
      : q.includes("włącz mikrofon") || q.includes("wlacz mikrofon") || q.includes("odcisz mikrofon") ? "mic-unmute"
        : q.includes("głośniej") || q.includes("glosniej") ? "up"
          : q.includes("ciszej") ? "down"
            : q.includes("wycisz") ? "mute"
              : "unmute";
    return { kind: "ubuntu_audio_control", action, raw };
  }

  // 10) Android App / Screen
  const androidOpenMatch = raw.match(/\b(?:otw[óo]rz|odpal|uruchom)\s+(?:na\s+telefonie|w\s+telefonie|na\s+androidzie)\s+([a-zA-Z0-9ążźćśęółńĄŻŹĆŚĘÓŁŃ._ -]{2,40})/i);
  if (androidOpenMatch) {
    return { kind: "android_app_launch", app: androidOpenMatch[1].trim(), raw };
  }
  if (/\b(?:co\s+(?:jest|mam)\s+(?:teraz\s+)?na\s+(?:ekranie\s+telefonu|telefonie)|odczytaj\s+ekran\s+telefonu)\b/i.test(q)) {
    return { kind: "android_screen_inspect", raw };
  }

  return null;
}

export function createWorldStateStore({ ubuntuDriver, androidBridge } = {}) {
  const sharedDrop = [];
  const recentActions = [];
  const sessionState = new Map(); // sessionId -> { lastExecution, activeTurnAbort, interruptedStep }

  let lastSnapshot = {
    updatedAt: 0,
    ubuntu: {
      sessionType: "headless",
      audioBackend: "none",
      headsetConnected: false,
      openWindows: [],
      activeWindow: null,
      clipboard: "",
      lastError: "",
      recentProjects: [],
    },
    android: {
      connected: false,
      transport: "offline",
      peer: null,
      adbDevices: [],
    },
    sharedDrop: [],
    recentActions: [],
  };

  function addDropItem({ kind = "text", value, title = "", sourceDevice = "ubuntu", targetDevice = "android", filePath = "" }) {
    const cleanVal = redactSecrets(String(value || "")).trim().slice(0, 8000);
    if (!cleanVal) return null;
    const item = {
      id: `drop_${crypto.randomBytes(6).toString("hex")}`,
      kind,
      value: cleanVal,
      title: redactSecrets(String(title || "")).slice(0, 140),
      sourceDevice,
      targetDevice,
      filePath,
      dropUrl: "",
      at: Date.now(),
    };
    sharedDrop.unshift(item);
    if (sharedDrop.length > 25) sharedDrop.length = 25;
    return item;
  }

  function getDropItem(id) {
    return sharedDrop.find((d) => d.id === String(id || "")) || null;
  }

  function recordAction(entry) {
    recentActions.unshift({
      id: `act_${crypto.randomBytes(5).toString("hex")}`,
      kind: entry.kind,
      target: redactSecrets(String(entry.target || "")).slice(0, 120),
      ok: Boolean(entry.ok),
      verified: Boolean(entry.verified),
      summary: redactSecrets(String(entry.summary || "")).slice(0, 220),
      at: Date.now(),
    });
    if (recentActions.length > 30) recentActions.length = 30;
  }

  function setSessionExecution(sessionId, execState) {
    const cur = sessionState.get(sessionId) || {};
    sessionState.set(sessionId, { ...cur, ...execState });
  }

  function getSessionExecution(sessionId) {
    return sessionState.get(sessionId) || {};
  }

  async function refreshSnapshot({ includeHeavy = false, signal } = {}) {
    const [caps, winRes, clipRes, androidSnap] = await Promise.all([
      ubuntuDriver ? ubuntuDriver.probeUbuntuCapabilities() : Promise.resolve({ sessionType: "headless", audioBackend: "none", headsetConnected: false }),
      ubuntuDriver ? ubuntuDriver.listUbuntuWindows({ signal }) : Promise.resolve({ windows: [] }),
      ubuntuDriver ? ubuntuDriver.readUbuntuClipboard({ signal }) : Promise.resolve({ text: "" }),
      androidBridge ? androidBridge.getAndroidSnapshot({ includeAdb: true, signal }) : Promise.resolve({ connected: false, transport: "offline", peer: null, adbDevices: [] }),
    ]);

    const windows = Array.isArray(winRes?.windows) ? winRes.windows : [];
    const activeWindow = windows.find((w) => w.active) || windows[0] || lastSnapshot.ubuntu.activeWindow || null;

    let recentProjects = lastSnapshot.ubuntu.recentProjects;
    let lastError = lastSnapshot.ubuntu.lastError;
    if (includeHeavy && ubuntuDriver) {
      recentProjects = ubuntuDriver.findRecentProjects({ limit: 5 });
      const errDiag = await ubuntuDriver.diagnoseUbuntuErrors({ signal });
      lastError = errDiag?.hasErrors ? errDiag.summary : "";
    }

    lastSnapshot = {
      updatedAt: Date.now(),
      ubuntu: {
        sessionType: caps.sessionType,
        audioBackend: caps.audioBackend,
        headsetConnected: Boolean(caps.headsetConnected),
        tools: caps.tools || {},
        openWindows: windows,
        activeWindow,
        clipboard: redactSecrets(clipRes?.text || ""),
        lastError,
        recentProjects,
      },
      android: androidSnap,
      sharedDrop: sharedDrop.slice(0, 8),
      recentActions: recentActions.slice(0, 10),
    };
    return lastSnapshot;
  }

  function getSnapshot() {
    return {
      ...lastSnapshot,
      sharedDrop: sharedDrop.slice(0, 8),
      recentActions: recentActions.slice(0, 10),
    };
  }

  return {
    addDropItem,
    getDropItem,
    recordAction,
    setSessionExecution,
    getSessionExecution,
    refreshSnapshot,
    getSnapshot,
  };
}
