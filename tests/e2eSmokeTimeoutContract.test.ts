import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(process.cwd());

async function waitForReadyWithTimeout(
  probeFn: () => Promise<boolean>,
  timeoutMs = 60000,
  intervalMs = 50,
): Promise<{ ok: boolean; errorPl?: string }> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (await probeFn()) return { ok: true };
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  return {
    ok: false,
    errorPl: `Aplikacja nie uruchomiła się w wymaganym czasie ${Math.round(timeoutMs / 1000)} s. Sprawdź port i logi startu.`,
  };
}

describe("M10 — Kontrakt nocnego testu dymnego (ADR-0025)", () => {
  it("kończy się czytelnym polskim błędem, gdy aplikacja nie wstanie w limicie czasu", async () => {
    const res = await waitForReadyWithTimeout(async () => false, 120, 20);
    expect(res.ok).toBe(false);
    expect(res.errorPl).toContain("Aplikacja nie uruchomiła się");
    expect(res.errorPl).toContain("Sprawdź port");
  });

  it("przechodzi natychmiast, gdy sonda odpowiada gotowością", async () => {
    let calls = 0;
    const res = await waitForReadyWithTimeout(async () => {
      calls += 1;
      return calls >= 2;
    }, 500, 10);
    expect(res.ok).toBe(true);
    expect(calls).toBe(2);
  });

  it("istnieją wbudowane narzędzia M10 bez nowych zależności npm (browser-operator + acceptance script)", () => {
    expect(fs.existsSync(path.join(ROOT, "electron", "browser-operator.cjs"))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, "scripts", "forge-ubuntu-acceptance.mjs"))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, "project-memory", "decisions", "ADR-0025-e2e-smoke-browser-operator-choice.md"))).toBe(true);
  });
});
