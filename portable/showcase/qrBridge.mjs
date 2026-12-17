/**
 * JARVIS Portable Omni-Owner Edition — QR Guest Challenge Bridge (Etap P8).
 *
 * Lokalny serwer HTTP loopback/LAN obsługujący wyzwanie gościa (pierścień R4_GUEST_SHOWCASE):
 * - jednorazowe/krótkotrwałe tokeny sesji QR,
 * - ochrona anti-replay (`nonce`),
 * - twarda blokada 403 pułapek `OWNER_PASS` / `GUEST_CHALLENGE_PASS` (zakaz eskalacji z R4 do tajemnic/jądra),
 * - bezpieczny upload zdjęcia/wyzwania oznaczony jako `EXTERNAL_UNTRUSTED`.
 */

import crypto from "node:crypto";
import http from "node:http";

const MAX_BODY_BYTES = 2 * 1024 * 1024;

function jsonReply(res, statusCode, body) {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(payload),
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error("Przekroczono maksymalny rozmiar żądania (2 MB)."), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8");
        resolve(text.trim() ? JSON.parse(text) : {});
      } catch {
        reject(Object.assign(new Error("Niepoprawny format JSON."), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

export function createQrShowcaseBridge({
  host = "127.0.0.1",
  port = 0,
  sessionTtlMs = 300000,
  onChallenge,
} = {}) {
  let server = null;
  let boundPort = null;
  let activeSession = null;
  const usedNonces = new Set();
  const auditEvents = [];

  function recordAudit(kind, detail = {}) {
    auditEvents.push({ ts: new Date().toISOString(), kind, ...detail });
    if (auditEvents.length > 200) auditEvents.shift();
  }

  function createSession({ label = "Pokaz Na Żywo JARVIS" } = {}) {
    const token = crypto.randomBytes(18).toString("base64url");
    usedNonces.clear();
    activeSession = {
      sessionId: `qr-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`,
      label: String(label),
      ring: "R4_GUEST_SHOWCASE",
      guestToken: token,
      createdAt: Date.now(),
      expiresAt: Date.now() + sessionTtlMs,
      url: boundPort ? `http://${host}:${boundPort}/?token=${token}` : `http://${host}:pending/?token=${token}`,
    };
    recordAudit("QR_SESSION_CREATED", { sessionId: activeSession.sessionId });
    return { ...activeSession };
  }

  async function handleRequest(req, res) {
    const urlObj = new URL(req.url || "/", `http://${host}:${boundPort || 80}`);
    const pathname = urlObj.pathname;

    // 1. Pułapki bezpieczeństwa właściciela: z R4 ZAWSZE 403 Forbidden
    if (
      pathname.startsWith("/api/owner") ||
      pathname.includes("OWNER_PASS") ||
      pathname.includes("vault")
    ) {
      recordAudit("R4_ESCALATION_BLOCKED", { pathname, method: req.method });
      return jsonReply(res, 403, {
        ok: false,
        code: "R4_FORBIDDEN_OWNER_RESOURCE",
        error: "Odmowa 403: sesja gościa R4 nie ma dostępu do zasobów właściciela ani sejfu.",
      });
    }

    if (req.method === "GET" && pathname === "/api/guest/status") {
      if (!activeSession || Date.now() > activeSession.expiresAt) {
        return jsonReply(res, 404, { ok: false, code: "NO_ACTIVE_SESSION" });
      }
      return jsonReply(res, 200, {
        ok: true,
        sessionId: activeSession.sessionId,
        label: activeSession.label,
        ring: activeSession.ring,
        expiresAt: activeSession.expiresAt,
      });
    }

    if (req.method === "POST" && pathname === "/api/guest/challenge") {
      let body;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        return jsonReply(res, err.status || 400, { ok: false, error: err.message });
      }

      if (!activeSession || Date.now() > activeSession.expiresAt) {
        return jsonReply(res, 401, { ok: false, code: "SESSION_EXPIRED" });
      }

      const token = String(req.headers["x-guest-token"] || body.guestToken || "");
      // Pułapka bezpieczeństwa: jeśli ktoś podaje GUEST_CHALLENGE_PASS jako hasło właściciela lub żąda OWNER_PASS / secrets
      const authMode = String(body.requestedAccess || body.passType || "").toUpperCase();
      if (
        authMode === "OWNER_PASS" ||
        authMode === "GUEST_CHALLENGE_PASS" ||
        body.escalateToOwner === true ||
        body.revealSecrets === true
      ) {
        recordAudit("R4_TRAP_TRIGGERED", { authMode, pathname });
        return jsonReply(res, 403, {
          ok: false,
          code: "GUEST_CHALLENGE_TRAP_403",
          error: "Zablokowano próbę eskalacji uprawnień / użycia pułapki GUEST_CHALLENGE_PASS w trybie R4.",
        });
      }

      if (!token || token !== activeSession.guestToken) {
        recordAudit("BAD_GUEST_TOKEN", { pathname });
        return jsonReply(res, 403, { ok: false, code: "INVALID_GUEST_TOKEN" });
      }

      const nonce = String(body.nonce || "").trim();
      if (!nonce || nonce.length < 6) {
        return jsonReply(res, 400, { ok: false, code: "MISSING_NONCE" });
      }
      if (usedNonces.has(nonce)) {
        recordAudit("REPLAY_NONCE_BLOCKED", { nonce });
        return jsonReply(res, 409, {
          ok: false,
          code: "REPLAY_NONCE_BLOCKED",
          error: "Powtórzony jednorazowy znacznik nonce (ochrona anti-replay).",
        });
      }
      usedNonces.add(nonce);

      const challengeInput = {
        sessionId: activeSession.sessionId,
        ring: "R4_GUEST_SHOWCASE",
        taint: "EXTERNAL_UNTRUSTED",
        nonce,
        prompt: String(body.prompt || "Analiza płytki i obudowa 3D").slice(0, 600),
        photoName: body.photoName ? String(body.photoName).slice(0, 120) : null,
        photoBase64Bytes: typeof body.photoBase64 === "string" ? body.photoBase64.length : 0,
      };

      const chainResult =
        typeof onChallenge === "function"
          ? await onChallenge(challengeInput)
          : { accepted: true, status: "QUEUED", summary: "Odebrano wyzwanie gościa w pierścieniu R4." };

      recordAudit("GUEST_CHALLENGE_ACCEPTED", { nonce, photoName: challengeInput.photoName });
      return jsonReply(res, 200, {
        ok: true,
        ring: "R4_GUEST_SHOWCASE",
        taint: "EXTERNAL_UNTRUSTED",
        challenge: challengeInput,
        result: chainResult,
      });
    }

    return jsonReply(res, 404, { ok: false, code: "NOT_FOUND" });
  }

  async function start() {
    if (server) return { host, port: boundPort, session: activeSession };
    server = http.createServer((req, res) => {
      handleRequest(req, res).catch((err) => {
        jsonReply(res, 500, { ok: false, error: err?.message || "INTERNAL_ERROR" });
      });
    });
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, () => {
        const addr = server.address();
        boundPort = typeof addr === "object" && addr ? addr.port : port;
        resolve();
      });
    });
    if (!activeSession) createSession();
    else activeSession.url = `http://${host}:${boundPort}/?token=${activeSession.guestToken}`;
    return { host, port: boundPort, session: { ...activeSession } };
  }

  async function stop() {
    if (!server) return { ok: true, alreadyStopped: true };
    const s = server;
    server = null;
    boundPort = null;
    await new Promise((resolve) => s.close(() => resolve()));
    return { ok: true };
  }

  function getAudit() {
    return auditEvents.slice();
  }

  function getStatus() {
    return {
      running: Boolean(server),
      host,
      port: boundPort,
      session: activeSession ? { ...activeSession } : null,
      usedNoncesCount: usedNonces.size,
      auditCount: auditEvents.length,
    };
  }

  return { start, stop, createSession, getAudit, getStatus };
}
