/**
 * JARVIS 6.3.3 — Weryfikacja pakowania app.asar + laptop-bridge (brak błędu Cannot find module './launch-app.cjs' w .deb/.AppImage/.exe)
 * oraz wykrywania rzeczywistej binarki /opt/JARVIS/jarvis-ai-assistant.
 */
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const updaterNative = require("../electron/updater-native.cjs");

describe("JARVIS 6.3.3 — spójność app.asar vs extraResources laptop-bridge", () => {
  const builder = JSON.parse(readFileSync("electron-builder.json", "utf8"));
  const bridgeSpec = (builder.extraResources || []).find(
    (entry: { from?: string; to?: string; filter?: string[] }) => entry.from === "electron" && entry.to === "laptop-bridge",
  );
  const movedOutOfAsar = new Set<string>(Array.isArray(bridgeSpec?.filter) ? bridgeSpec.filter : []);

  it("electron-builder przenosi moduły mostka do laptop-bridge, więc main.cjs ładuje je przez requireElectronModule", () => {
    expect(movedOutOfAsar.size).toBeGreaterThanOrEqual(9);
    const mainSrc = readFileSync("electron/main.cjs", "utf8");
    expect(mainSrc).toContain("function requireElectronModule(");
    expect(mainSrc).toContain('"laptop-bridge"');

    // Żaden moduł przeniesiony poza app.asar NIE może być ładowany w main.cjs przez gołe require("./...").
    for (const fileName of movedOutOfAsar) {
      expect(mainSrc).not.toContain(`require("./${fileName}")`);
      expect(mainSrc).not.toContain(`require('./${fileName}')`);
    }
  });

  it("żaden plik pozostający w app.asar/electron nie wymaga bezpośrednio pliku przeniesionego do laptop-bridge, a pliki w laptop-bridge są samowystarczalne", () => {
    const { readdirSync } = require("node:fs") as typeof import("node:fs");
    const electronFiles = readdirSync("electron").filter((f) => f.endsWith(".cjs"));
    const relRequireRe = /require\(\s*["']\.\/([^"']+\.cjs)["']\s*\)/g;

    for (const file of electronFiles) {
      const content = readFileSync(path.join("electron", file), "utf8");
      const matches = [...content.matchAll(relRequireRe)].map((m) => m[1]);
      if (movedOutOfAsar.has(file)) {
        // Wewnątrz resources/laptop-bridge ./X.cjs musi też leżeć w laptop-bridge
        for (const dep of matches) {
          expect(movedOutOfAsar.has(dep)).toBe(true);
        }
      } else {
        // Wewnątrz app.asar/electron gołe require("./X.cjs") nie może wskazywać pliku wyjętego przez extraResources
        for (const dep of matches) {
          expect(movedOutOfAsar.has(dep)).toBe(false);
        }
      }
    }
  });

  it("detectLinuxInstallKind rozpoznaje /opt/JARVIS/jarvis-ai-assistant jako instalację .deb", () => {
    expect(
      updaterNative.detectLinuxInstallKind({
        platform: "linux",
        env: {},
        execPath: "/opt/JARVIS/jarvis-ai-assistant",
        isPackaged: true,
        fsMod: { existsSync: () => false },
      }),
    ).toBe("deb");

    expect(
      updaterNative.detectLinuxInstallKind({
        platform: "linux",
        env: {},
        execPath: "/usr/local/bin/other",
        isPackaged: false,
        fsMod: { existsSync: (p: string) => p === "/opt/JARVIS/jarvis-ai-assistant" },
      }),
    ).toBe("deb");
  });

  it("main.cjs resolveDebInstalledBinary i install-ubuntu-ready.sh używają /opt/JARVIS/jarvis-ai-assistant", () => {
    const mainSrc = readFileSync("electron/main.cjs", "utf8");
    const installer = readFileSync("scripts/install-ubuntu-ready.sh", "utf8");
    expect(mainSrc).toContain("/opt/JARVIS/jarvis-ai-assistant");
    expect(installer).toContain("/opt/JARVIS/jarvis-ai-assistant");
    expect(installer).toContain("apparmor_restrict_unprivileged_userns");
    expect(installer).toContain('"$WAS_RUNNING" -eq 1 || "$AUTO_START" -eq 1');
  });
});
