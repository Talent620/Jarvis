/**
 * JARVIS Portable Omni-Owner Edition — Universal Integration Operator (Etap P5).
 *
 * Zapewnia uczciwe sondowanie narzędzi na hoście, OAuth 2.0 PKCE (S256),
 * ścisłą białą listę brokera Polkit oraz kaskadę automatyzacji Linux (X11/Wayland).
 */

import crypto from "node:crypto";
import fs from "node:fs";
import { execFileSync } from "node:child_process";

const POLKIT_ALLOWLIST = new Map([
  ["org.jarvis.host.info", { command: "uname", args: ["-a"], description: "Odczyt informacji o jądrze Linux" }],
  ["org.jarvis.audio.wireplumber-status", { command: "wpctl", args: ["status"], description: "Inspekcja węzłów PipeWire/WirePlumber" }],
  ["org.jarvis.usb.list-serial", { command: "ls", args: ["-1", "/dev"], description: "Lista portów szeregowych bez uprawnień root" }],
]);

function checkBin(binName) {
  try {
    const out = execFileSync("which", [binName], { timeout: 1200, stdio: ["ignore", "pipe", "ignore"] });
    const p = String(out || "").trim();
    return p ? { available: true, path: p, status: "CONNECTED" } : { available: false, path: null, status: "UNAVAILABLE" };
  } catch {
    return { available: false, path: null, status: "UNAVAILABLE" };
  }
}

/** Uczciwie bada narzędzia CLI i urządzenia USB/Serial dostępne na bieżącym hoście. */
export function probeHostIntegrations() {
  const tools = ["node", "git", "python3", "gdrive", "wpctl", "docker", "gh", "openscad", "rclone", "mosquitto"];
  const binaries = {};
  for (const t of tools) {
    binaries[t] = checkBin(t);
  }

  let serialPorts = [];
  try {
    serialPorts = fs
      .readdirSync("/dev")
      .filter((name) => /^tty(USB|ACM)\d+$/.test(name))
      .map((name) => `/dev/${name}`);
  } catch {
    serialPorts = [];
  }

  const sessionType = String(process.env.XDG_SESSION_TYPE || (process.env.WAYLAND_DISPLAY ? "wayland" : "x11")).toLowerCase();
  return {
    checkedAt: new Date().toISOString(),
    sessionType,
    binaries,
    serialPorts,
    printerHardwareState: serialPorts.length > 0 ? "SERIAL_DETECTED" : "PRINTER_OFFLINE",
  };
}

/** Generuje parę OAuth 2.0 PKCE S256 (code_verifier + code_challenge). */
export function createPkcePair() {
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  return {
    codeVerifier: verifier,
    codeChallenge: challenge,
    codeChallengeMethod: "S256",
  };
}

/** Buduje bezpieczny URL autoryzacji OAuth 2.0 PKCE S256. */
export function buildOAuthAuthorizationUrl({ authEndpoint, clientId, redirectUri, scope = "", state, codeChallenge }) {
  const url = new URL(authEndpoint);
  if (url.protocol !== "https:") {
    throw Object.assign(new Error("OAuth wymaga protokołu HTTPS."), { code: "OAUTH_INSECURE_ENDPOINT" });
  }
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", String(clientId));
  url.searchParams.set("redirect_uri", String(redirectUri));
  if (scope) url.searchParams.set("scope", String(scope));
  if (state) url.searchParams.set("state", String(state));
  url.searchParams.set("code_challenge", String(codeChallenge));
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

/** Waliduje żądanie brokera Polkit względem twardej białej listy dozwolonych akcji. */
export function validatePolkitAction(actionId, extraArgs = []) {
  const cleanId = String(actionId || "").trim();
  const entry = POLKIT_ALLOWLIST.get(cleanId);
  if (!entry) {
    return {
      allowed: false,
      code: "POLKIT_ACTION_DENIED",
      reason: `Akcja „${cleanId}” nie znajduje się na białej liście brokera Polkit.`,
    };
  }
  if (Array.isArray(extraArgs) && extraArgs.length > 0) {
    return {
      allowed: false,
      code: "POLKIT_EXTRA_ARGS_DENIED",
      reason: "Dodatkowe argumenty spoza definicji akcji Polkit są zabronione.",
    };
  }
  return {
    allowed: true,
    code: "ALLOWED",
    actionId: cleanId,
    command: entry.command,
    args: entry.args.slice(),
    description: entry.description,
  };
}

/** Wybiera bezpieczną kaskadę warstw automatyzacji desktopu Linux (X11 vs Wayland). */
export function selectLinuxAutomationCascade({ sessionType = "x11", hasAtSpi = true, hasXdotool = true, hasPlaywright = true } = {}) {
  const mode = String(sessionType || "x11").toLowerCase();
  const steps = [];
  if (hasAtSpi) steps.push({ layer: "AT_SPI2_DBUS", priority: 1, reason: "Semantyczne drzewo dostępności (najbardziej niezawodne)" });
  if (mode === "x11" && hasXdotool) {
    steps.push({ layer: "X11_XDOTOOL", priority: 2, reason: "Bezpośrednie sterowanie X11/Openbox na LXQt" });
  } else if (mode === "wayland") {
    steps.push({ layer: "XDG_DESKTOP_PORTAL", priority: 2, reason: "Bezpieczny portal Wayland zamiast surowego X11" });
  }
  if (hasPlaywright) steps.push({ layer: "PLAYWRIGHT_ISOLATED", priority: 3, reason: "Izolowany kontekst przeglądarki bez ciasteczek właściciela" });
  steps.push({ layer: "VISION_OCR_READONLY", priority: 4, reason: "Awaryjny odczyt wizualny bez eskalacji uprawnień" });
  return { sessionType: mode, cascade: steps };
}
