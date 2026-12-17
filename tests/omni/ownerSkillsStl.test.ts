import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  AtomicRollbackJournal,
  evaluateAccessDecision,
  isProtectedKernelPath,
  PROTECTED_KERNEL_PATHS,
} from "../../src/lib/omni/ownerAccess";
import { auditStlWatertight, generateWaterproofEnclosureStl } from "../../src/lib/omni/stlGenerator";
import {
  buildOAuthAuthorizationUrl,
  createPkcePair,
  probeHostIntegrations,
  selectLinuxAutomationCascade,
  validatePolkitAction,
} from "../../portable/operator/universalOperator.mjs";

describe("JARVIS Omni P5 — Owner Access R0-R4, CaMeL, Operator i Generator STL", () => {
  it("1. PROTECTED_KERNEL_PATHS w TS dokładnie pokrywa się z portable/protected-kernel-paths.json", () => {
    const raw = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), "portable/protected-kernel-paths.json"), "utf8"),
    ) as { paths: string[] };
    expect(PROTECTED_KERNEL_PATHS).toEqual(raw.paths);
  });

  it("2. isProtectedKernelPath wyłapuje pliki jądra, prefiksy katalogów oraz path traversal '..'", () => {
    expect(isProtectedKernelPath("portable/core/vault.mjs")).toBe(true);
    expect(isProtectedKernelPath("./launcher/boot-watchdog.mjs")).toBe(true);
    expect(isProtectedKernelPath("../../etc/passwd")).toBe(true);
    expect(isProtectedKernelPath("src/components/WorldBrainWorkspace.tsx")).toBe(false);
  });

  it("3. evaluateAccessDecision blokuje zapis jądra w R1/R2 oraz izoluje R4_GUEST_SHOWCASE", () => {
    const d1 = evaluateAccessDecision({
      ring: "R2_AUTONOMOUS_SAFE",
      action: "write_workspace",
      targetPath: "portable/core/vault.mjs",
    });
    expect(d1.allowed).toBe(false);
    expect(d1.code).toBe("KERNEL_PATH_PROTECTED");

    const dR0 = evaluateAccessDecision({
      ring: "R0_KERNEL_LOCKED",
      action: "write_kernel",
      targetPath: "portable/core/vault.mjs",
      ownerApproved: true,
    });
    expect(dR0.allowed).toBe(true);

    const guestSecret = evaluateAccessDecision({
      ring: "R4_GUEST_SHOWCASE",
      action: "secret_access",
    });
    expect(guestSecret.allowed).toBe(false);
    expect(guestSecret.code).toBe("GUEST_R4_FORBIDDEN");

    const guestRun = evaluateAccessDecision({
      ring: "R4_GUEST_SHOWCASE",
      action: "showcase_run",
    });
    expect(guestRun.allowed).toBe(true);
  });

  it("4. CaMeL blokuje zapis pochodzący z EXTERNAL_UNTRUSTED i AtomicRollbackJournal cofa w odwrotnej kolejności", () => {
    const taintedWrite = evaluateAccessDecision({
      ring: "R1_OWNER_SUPERVISED",
      action: "write_workspace",
      targetPath: "src/App.tsx",
      taint: "EXTERNAL_UNTRUSTED",
    });
    expect(taintedWrite.allowed).toBe(false);
    expect(taintedWrite.code).toBe("TAINTED_WRITE_BLOCKED");

    const state = new Map<string, string>([
      ["a.txt", "origA"],
      ["b.txt", "origB"],
    ]);
    const j = new AtomicRollbackJournal();
    j.recordBackup("a.txt", state.get("a.txt") ?? null);
    state.set("a.txt", "badA");
    j.recordBackup("b.txt", state.get("b.txt") ?? null);
    state.set("b.txt", "badB");
    const restored = j.rollback((k, v) => {
      if (v === null) state.delete(k);
      else state.set(k, v);
    });
    expect(restored).toBe(2);
    expect(state.get("a.txt")).toBe("origA");
    expect(state.get("b.txt")).toBe("origB");
  });

  it("5. generateWaterproofEnclosureStl tworzy w 100% domkniętą (watertight) siatkę STL z pokrywą i BOM", () => {
    const stl = generateWaterproofEnclosureStl({
      name: "PWM-ESP32-IP65",
      pcbWidthMm: 70,
      pcbDepthMm: 50,
      pcbHeightMm: 22,
      gasketGroove: true,
      mountingEars: true,
      standoffs: true,
      includeLid: true,
    });
    expect(stl.filename).toBe("pwm-esp32-ip65.stl");
    expect(stl.triangleCount).toBeGreaterThanOrEqual(100);
    expect(stl.watertightAudit.isWatertight).toBe(true);
    expect(stl.watertightAudit.nonManifoldEdges).toBe(0);
    expect(stl.watertightAudit.degenerateTriangles).toBe(0);
    expect(stl.bomNotes.some((n) => n.includes("PETG"))).toBe(true);

    // Upewnij się że uszkodzona siatka zostanie wykryta przez auditStlWatertight
    const broken = auditStlWatertight("solid broken\n  facet normal 0 0 1\n    outer loop\n      vertex 0 0 0\n      vertex 1 0 0\n      vertex 0 1 0\n    endloop\n  endfacet\nendsolid broken");
    expect(broken.isWatertight).toBe(false);
    expect(broken.nonManifoldEdges).toBeGreaterThan(0);
  });

  it("6. Universal Operator sprawdza OAuth PKCE S256, białą listę Polkit i uczciwe sondy hosta", () => {
    const pkce = createPkcePair();
    expect(pkce.codeChallengeMethod).toBe("S256");
    expect(pkce.codeVerifier.length).toBeGreaterThanOrEqual(32);
    const url = buildOAuthAuthorizationUrl({
      authEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
      clientId: "jarvis-cli",
      redirectUri: "http://127.0.0.1:41999/cb",
      scope: "openid",
      state: "st-1",
      codeChallenge: pkce.codeChallenge,
    });
    expect(url).toContain("code_challenge_method=S256");

    expect(() =>
      buildOAuthAuthorizationUrl({
        authEndpoint: "http://insecure.example.com/auth",
        clientId: "x",
        redirectUri: "http://127.0.0.1/cb",
        codeChallenge: pkce.codeChallenge,
      }),
    ).toThrow();

    expect(validatePolkitAction("org.jarvis.host.info").allowed).toBe(true);
    expect(validatePolkitAction("org.jarvis.host.info", ["--inject"]).allowed).toBe(false);
    expect(validatePolkitAction("sudo.rm.rf").allowed).toBe(false);

    const probe = probeHostIntegrations();
    expect(probe.binaries.node.available).toBe(true);
    expect(["SERIAL_DETECTED", "PRINTER_OFFLINE"]).toContain(probe.printerHardwareState);

    const x11Cascade = selectLinuxAutomationCascade({ sessionType: "x11" });
    expect(x11Cascade.cascade.map((s) => s.layer)).toContain("X11_XDOTOOL");
    const waylandCascade = selectLinuxAutomationCascade({ sessionType: "wayland" });
    expect(waylandCascade.cascade.map((s) => s.layer)).toContain("XDG_DESKTOP_PORTAL");
  });
});
