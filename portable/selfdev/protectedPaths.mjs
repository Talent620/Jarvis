/**
 * JARVIS Portable Omni-Owner Edition — Ochrona Jądra dla Self-Dev (Etap P6).
 *
 * Ładuje `portable/protected-kernel-paths.json` i twardo blokuje próby modyfikacji
 * bez pierścienia R0_KERNEL_LOCKED oraz jawnej lokalnej zgody właściciela.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_CFG_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../protected-kernel-paths.json");

export function loadProtectedKernelPaths(configPath = DEFAULT_CFG_PATH) {
  const raw = JSON.parse(fs.readFileSync(configPath, "utf8"));
  return Array.isArray(raw.paths) ? raw.paths.slice() : [];
}

export function normalizeRepoRelPath(p) {
  return String(p || "")
    .replace(/\\/g, "/")
    .trim()
    .replace(/^\.\/+/, "")
    .replace(/^\/+/, "")
    .replace(/\/{2,}/g, "/");
}

export function isKernelPathProtected(targetPath, protectedList = loadProtectedKernelPaths()) {
  const norm = normalizeRepoRelPath(targetPath);
  if (!norm) return true;
  if (norm.split("/").includes("..")) return true;
  for (const rule of protectedList) {
    if (rule.endsWith("/")) {
      if (norm === rule.slice(0, -1) || norm.startsWith(rule)) return true;
    } else if (norm === rule) {
      return true;
    }
  }
  return false;
}

/** Sprawdza dopuszczalność zapisu listy plików przez misję Self-Dev. */
export function assertSelfDevPathsAllowed(paths = [], { ring = "R2_AUTONOMOUS_SAFE", ownerApproved = false, protectedList } = {}) {
  const rules = protectedList || loadProtectedKernelPaths();
  const blocked = [];
  for (const p of paths) {
    if (isKernelPathProtected(p, rules)) {
      if (!(ring === "R0_KERNEL_LOCKED" && ownerApproved === true)) {
        blocked.push(normalizeRepoRelPath(p));
      }
    }
  }
  if (blocked.length > 0) {
    const err = new Error(`Zablokowano zapis do chronionych ścieżek jądra (PROTECTED_KERNEL_PATHS): ${blocked.join(", ")}`);
    err.code = "KERNEL_PATH_PROTECTED";
    err.blockedPaths = blocked;
    throw err;
  }
  return { ok: true, checked: paths.length };
}
