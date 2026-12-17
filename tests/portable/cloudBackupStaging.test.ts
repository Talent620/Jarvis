import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { initPortableRoot } from "../../portable/core/paths.mjs";
import { stageCloudBackupBundle, verifyStagedChecksums } from "../../portable/cloud/gdriveBackup.mjs";

const tempDirs: string[] = [];

function mkTmp(prefix = "jarvis-p9-"): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const d = tempDirs.pop();
    if (d && fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true });
  }
});

describe("JARVIS Omni P9 — Cloud Backup Staging & Weryfikacja 4-częściowej paczki", () => {
  it("1. tworzy i weryfikuje 4 pliki (repo.bundle, profile.jvault, RESTORE_INSTRUCTIONS_PL.md, SHA256SUMS.txt) bez wycieku hasła", async () => {
    const base = mkTmp();
    const repo = path.join(base, "repo");
    const portableRoot = path.join(base, "portable");
    const outDir = path.join(base, "stage");
    fs.mkdirSync(repo, { recursive: true });
    initPortableRoot(portableRoot);
    fs.writeFileSync(path.join(portableRoot, "vault", "secrets.jvs"), "{\"v\":1,\"mock\":true}", "utf8");

    execFileSync("git", ["-C", repo, "init"], { stdio: "ignore" });
    execFileSync("git", ["-C", repo, "config", "user.email", "test@jarvis.local"], { stdio: "ignore" });
    execFileSync("git", ["-C", repo, "config", "user.name", "JARVIS"], { stdio: "ignore" });
    fs.writeFileSync(path.join(repo, "app.js"), "console.log('omni');\n", "utf8");
    execFileSync("git", ["-C", repo, "add", "app.js"], { stdio: "ignore" });
    execFileSync("git", ["-C", repo, "commit", "-m", "initial"], { stdio: "ignore" });

    const secretPass = "SuperTajneHasloKapsuly-2026!";
    const res = await stageCloudBackupBundle({
      repoDir: repo,
      portableRoot,
      outDir,
      capsulePassword: secretPass,
      label: "v3.0-test",
      kdf: { N: 1024, r: 8, p: 1 },
    });

    expect(res.ok).toBe(true);
    expect(res.verified.gitBundle).toBe(true);
    expect(res.verified.jvaultCapsule).toBe(true);
    expect(res.verified.checksums).toBe(true);
    expect(res.files.map((f) => f.name)).toEqual([
      "repo.bundle",
      "profile.jvault",
      "RESTORE_INSTRUCTIONS_PL.md",
      "SHA256SUMS.txt",
    ]);

    // Sprawdź że hasło kapsuły NIE wyciekło do żadnego pliku paczki
    for (const f of res.files) {
      const raw = fs.readFileSync(f.path);
      expect(raw.includes(Buffer.from(secretPass, "utf8"))).toBe(false);
    }

    const verifyAgain = verifyStagedChecksums(outDir);
    expect(verifyAgain.ok).toBe(true);
  });

  it("2. odrzuca słabe hasło kapsuły (< 10 znaków)", async () => {
    const base = mkTmp("jarvis-p9-weak-");
    await expect(
      stageCloudBackupBundle({
        repoDir: process.cwd(),
        portableRoot: base,
        outDir: path.join(base, "out"),
        capsulePassword: "short",
      }),
    ).rejects.toThrow(/10/);
  });
});
