import path from "node:path";
import os from "node:os";
import { createHmac, timingSafeEqual } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";

export const CLOUD_CONTROL_COOKIE = "jarvis_cloud_session";

export function cloudStateRoot() {
  return process.env.CLOUDPC_STATE_ROOT || path.join(process.env.XDG_STATE_HOME || path.join(os.homedir(), ".local", "state"), "jarvis-cloud-desktop");
}

export function cookieValue(header, name = CLOUD_CONTROL_COOKIE) {
  for (const part of String(header || "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return "";
}

function safeEqual(a, b) { return a.length === b.length && timingSafeEqual(a, b); }

export function verifyCloudSessionToken(token, key, now = Date.now()) {
  if (!Buffer.isBuffer(key) || key.length !== 32) return false;
  const [payload, signature, extra] = String(token || "").split(".");
  if (!payload || !signature || extra) return false;
  const expected = createHmac("sha256", key).update(payload).digest();
  let actual;
  try { actual = Buffer.from(signature, "base64url"); } catch { return false; }
  if (!safeEqual(expected, actual)) return false;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return Number(data.exp) > now && typeof data.nonce === "string";
  } catch { return false; }
}

export function hasCloudSession(cookieHeader, stateRoot = cloudStateRoot()) {
  try {
    const keyPath = path.join(stateRoot, "control-session.key");
    const st = lstatSync(keyPath);
    if (st.isSymbolicLink() || st.uid !== process.getuid() || (st.mode & 0o077) !== 0) return false;
    const key = readFileSync(keyPath);
    return verifyCloudSessionToken(cookieValue(cookieHeader), key);
  } catch { return false; }
}
