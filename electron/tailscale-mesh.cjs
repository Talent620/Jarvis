"use strict";

/**
 * JARVIS 7.0 — Detektor Prywatnej Sieci Tailscale Sovereign Mesh (Ubuntu ↔ Android APK)
 *
 * Wykrywa adresy IPv4 z puli Tailscale CGNAT (100.64.0.0/10) oraz stan demona `tailscale`.
 * Zero otwartych portów na routerze — pozwala aplikacji Android APK bezpiecznie łączyć się
 * z domowym komputerem Ubuntu (FTS5, pulpit, Ollama) spoza domu po LTE/5G.
 */

const os = require("node:os");
const { execFileSync } = require("node:child_process");

const TAILSCALE_INSTALL_HINT = "curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up";

function isTailscaleCgnatIpv4(ip) {
  const parts = String(ip || "").trim().split(".");
  if (parts.length !== 4) return false;
  const a = Number(parts[0]);
  const b = Number(parts[1]);
  const c = Number(parts[2]);
  const d = Number(parts[3]);
  if (![a, b, c, d].every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) return false;
  return a === 100 && b >= 64 && b <= 127;
}

function extractTailscaleIpsFromInterfaces(ifaces) {
  const out = [];
  const src = ifaces || os.networkInterfaces();
  for (const [name, list] of Object.entries(src || {})) {
    if (!Array.isArray(list)) continue;
    const isTsName = /tailscale|^ts\d+/i.test(name);
    for (const entry of list) {
      if (!entry || entry.internal) continue;
      if (entry.family !== "IPv4" && entry.family !== 4) continue;
      if (isTsName || isTailscaleCgnatIpv4(entry.address)) {
        if (!out.includes(entry.address)) out.push(entry.address);
      }
    }
  }
  return out;
}

function detectTailscaleStatus(opts = {}) {
  const run = opts.run || ((bin, args) => execFileSync(bin, args, {
    encoding: "utf8",
    timeout: 1800,
    stdio: ["ignore", "pipe", "ignore"],
  }));

  const ifaceIps = extractTailscaleIpsFromInterfaces(opts.interfaces);
  let installed = false;
  let running = ifaceIps.length > 0;
  let magicDns = "";
  let peerCount = 0;
  const ips = ifaceIps.slice();

  try {
    const binPath = String(run("which", ["tailscale"]) || "").trim();
    if (binPath) installed = true;
  } catch {
    installed = false;
  }

  if (installed) {
    try {
      const raw = String(run("tailscale", ["status", "--json"]) || "").trim();
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.BackendState === "Running") running = true;
        const selfIps = parsed && parsed.Self && Array.isArray(parsed.Self.TailscaleIPs)
          ? parsed.Self.TailscaleIPs
          : [];
        for (const ip of selfIps) {
          if (typeof ip === "string" && ip.includes(".") && !ips.includes(ip)) {
            ips.push(ip);
          }
        }
        if (parsed && parsed.Self && parsed.Self.DNSName) {
          magicDns = String(parsed.Self.DNSName).replace(/\.$/, "");
        }
        if (parsed && parsed.Peer && typeof parsed.Peer === "object") {
          peerCount = Object.keys(parsed.Peer).length;
        }
      }
    } catch {
      /* daemon zatrzymany lub brak uprawnień */
    }
  }

  return {
    ok: true,
    installed,
    running,
    tailscaleIps: ips,
    magicDns,
    peerCount,
    installHint: TAILSCALE_INSTALL_HINT,
  };
}

module.exports = {
  isTailscaleCgnatIpv4,
  extractTailscaleIpsFromInterfaces,
  detectTailscaleStatus,
  TAILSCALE_INSTALL_HINT,
};
