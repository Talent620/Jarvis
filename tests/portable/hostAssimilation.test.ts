import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { initPortableRoot } from "../../portable/core/paths.mjs";
import {
  listKnownHosts,
  runBackgroundDiscovery,
  runFastStartAssimilation,
} from "../../portable/host/hostAssimilation.mjs";

const tempDirs: string[] = [];

function mkTmp(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-p7-"));
  tempDirs.push(dir);
  initPortableRoot(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d && fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true });
  }
});

describe("JARVIS Omni P7 — Staged Host Assimilation (FAST START + BACKGROUND DISCOVERY)", () => {
  it("1. FAST START kończy w < 150 ms i rzetelnie odczytuje CPU/AVX2/RAM oraz FS nośnika", () => {
    const root = mkTmp();
    const prof = runFastStartAssimilation({ root, hostId: "optiplex7010-usb", hostnameOverride: "optiplex-lab" });
    expect(prof.fastStartMs).toBeLessThan(150);
    expect(prof.cpu.cores).toBeGreaterThanOrEqual(1);
    expect(typeof prof.cpu.hasAvx2).toBe("boolean");
    expect(prof.ramMb.total).toBeGreaterThan(256);
    expect(prof.hostname).toBe("optiplex-lab");
    expect(fs.existsSync(path.join(root, "cache", "hosts", "optiplex7010-usb", "host-profile.json"))).toBe(true);
  });

  it("2. izoluje profile i wyniki BACKGROUND DISCOVERY między dwoma hostami (hostA vs hostB)", async () => {
    const root = mkTmp();
    runFastStartAssimilation({ root, hostId: "host-a", hostnameOverride: "maszyna-a" });
    runFastStartAssimilation({ root, hostId: "host-b", hostnameOverride: "maszyna-b" });

    const discA = await runBackgroundDiscovery({ root, hostId: "host-a", checkOllama: false });
    expect(discA.hostname).toBe("maszyna-a");
    expect(discA.binaries.node.available).toBe(true);
    expect(["SERIAL_DETECTED", "PRINTER_OFFLINE"]).toContain(discA.printerHardwareState);

    const known = listKnownHosts(root);
    expect(known).toHaveLength(2);
    const a = known.find((h) => h.hostId === "host-a");
    const b = known.find((h) => h.hostId === "host-b");
    expect(a?.profile?.hostname).toBe("maszyna-a");
    expect(a?.discovery?.hostname).toBe("maszyna-a");
    expect(b?.profile?.hostname).toBe("maszyna-b");
    expect(b?.discovery).toBeNull();
  });
});
