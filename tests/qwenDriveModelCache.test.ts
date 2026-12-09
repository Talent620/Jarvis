import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { afterAll, describe, expect, it } from "vitest";
import {
  buildQwenDriveCachePlan,
  QWEN38_DRIVE_CACHE_ROOT,
  QWEN38_LOCAL_STAGE_ROOT,
  selectFasterStagingSource,
} from "../src/lib/driveWarehouse";

const REPO_ROOT = path.resolve(process.cwd());
const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function runPyScript(pyCode: string, envExtra: Record<string, string> = {}): Record<string, unknown> {
  const out = execFileSync("python3", ["-c", pyCode], {
    cwd: REPO_ROOT,
    env: { ...process.env, ...envExtra },
    encoding: "utf8",
  });
  return JSON.parse(out.trim()) as Record<string, unknown>;
}

afterAll(() => {
  for (const d of tempDirs) {
    try {
      fs.rmSync(d, { recursive: true, force: true });
    } catch {
      /* ignore cleanup */
    }
  }
});

describe("JARVIS v6.0 — Google Drive Persistent Model Cache & Staging NVMe", () => {
  it("TS helper buildQwenDriveCachePlan & selectFasterStagingSource planuje ścieżki Drive i staging NVMe", () => {
    const plan = buildQwenDriveCachePlan({
      variantKey: "qwen38_mxfp4",
      repoId: "RedHatAI/Qwen3.8-27B-MXFP4",
      revision: "827157c687e48f7b7e69002465cad08a7ad6b7e9",
      diskSizeGiB: 18.47,
    });
    expect(plan.driveDir).toContain(QWEN38_DRIVE_CACHE_ROOT);
    expect(plan.localStageDir).toContain(QWEN38_LOCAL_STAGE_ROOT);
    expect(plan.neverServeFromDriveFuse).toBe(true);
    expect(plan.stagingSequence).toEqual([
      "MOUNT_DRIVE",
      "CHECK_MODEL_MANIFEST",
      "CHECK_FILE_COMPLETENESS",
      "CHECK_STORAGE",
      "STAGE_MODEL_TO_CONTENT",
      "VERIFY_LOCAL_COPY",
      "LOAD_MODEL",
      "HEALTH_CHECK",
      "START_API",
    ]);

    const driveFaster = selectFasterStagingSource(12.4, 48.2);
    expect(driveFaster.preferredSource).toBe("drive_to_content");
    expect(driveFaster.preserveDriveBackup).toBe(true);

    const hfFaster = selectFasterStagingSource(62.1, 21.3);
    expect(hfFaster.preferredSource).toBe("hf_to_content");
    expect(hfFaster.preserveDriveBackup).toBe(true);

    const unmeasured = selectFasterStagingSource(null, null);
    expect(unmeasured.preferredSource).toBe("unmeasured");
  });

  it("Python qwen_drive_cache.py obsługuje atomowe pobieranie do Drive, manifest SHA-256, deduplikację i staging do /content", () => {
    const root = makeTempDir("jarvis-qwen-cache-");
    const driveRoot = path.join(root, "MyDrive", "JARVIS_MODELS");
    const legacyDir = path.join(root, "MyDrive", "JARVIS_AI_MODELS", "existing_qwen");
    const localRoot = path.join(root, "content", "JARVIS_MODELS");
    fs.mkdirSync(legacyDir, { recursive: true });
    fs.writeFileSync(path.join(legacyDir, "marker.txt"), "keep-me", "utf8");

    const res = runPyScript(`
import json, sys
from pathlib import Path
sys.path.insert(0, "scripts")
import qwen_drive_cache as qdc

drive_root = Path(${JSON.stringify(driveRoot)})
local_root = Path(${JSON.stringify(localRoot)})

def fake_dl(repo_id, rev, tmp_dir):
    (tmp_dir / "config.json").write_text('{"model_type":"qwen3_5"}', encoding="utf-8")
    (tmp_dir / "tokenizer.json").write_text('{"version":"1.0"}', encoding="utf-8")
    (tmp_dir / "model-00001-of-00001.safetensors").write_bytes(b"FAKE_SAFETENSORS_WEIGHTS_V6" * 64)
    return tmp_dir

p1 = qdc.prepare_drive_cache("qwen38_mxfp4", drive_root, required_bytes_override=1024, downloader_fn=fake_dl)
p2 = qdc.prepare_drive_cache("qwen38_mxfp4", drive_root, required_bytes_override=1024, downloader_fn=fake_dl)
s1 = qdc.stage_model_to_local_disk("qwen38_mxfp4", drive_root, local_root, hf_download_seconds_ref=50.0)
s2 = qdc.stage_model_to_local_disk("qwen38_mxfp4", drive_root, local_root, hf_download_seconds_ref=50.0)
print(json.dumps({"p1": p1, "p2": p2, "s1": s1, "s2": s2}))
`);

    const p1 = res.p1 as Record<string, unknown>;
    const p2 = res.p2 as Record<string, unknown>;
    const s1 = res.s1 as Record<string, unknown>;
    const s2 = res.s2 as Record<string, unknown>;

    expect(p1.ok).toBe(true);
    expect(p1.action).toBe("downloaded_to_drive_cache");
    const manifest = p1.manifest as Record<string, unknown>;
    expect(manifest.checksum_provenance).toBe("local_cache_integrity_only");
    expect(manifest.source_repo).toBe("RedHatAI/Qwen3.8-27B-MXFP4");
    expect(p2.action).toBe("reused_drive_cache");

    expect(s1.ok).toBe(true);
    expect(s1.action).toBe("staged_drive_to_local");
    expect(s1.recommended_faster_source).toBe("drive_to_content");
    expect(s2.action).toBe("reused_local_stage");
    // Starszy folder JARVIS_AI_MODELS pozostał nietknięty
    expect(fs.readFileSync(path.join(legacyDir, "marker.txt"), "utf8")).toBe("keep-me");
  });

  it("Python qwen_drive_cache.py odrzuca sekrety (.env/tokeny), wykrywa uszkodzone SHA-256 i zatrzymuje się przy braku miejsca", () => {
    const root = makeTempDir("jarvis-qwen-sec-");
    const driveRoot = path.join(root, "MyDrive", "JARVIS_MODELS");

    const res = runPyScript(`
import json, sys
from pathlib import Path
sys.path.insert(0, "scripts")
import qwen_drive_cache as qdc

drive_root = Path(${JSON.stringify(driveRoot)})

# 1. Próba włożenia pliku sekretów (.env)
def dl_with_secret(repo_id, rev, tmp_dir):
    (tmp_dir / "config.json").write_text("{}", encoding="utf-8")
    (tmp_dir / "tokenizer.json").write_text("{}", encoding="utf-8")
    (tmp_dir / ".env.local").write_text("SECRET=123", encoding="utf-8")
    (tmp_dir / "weights.safetensors").write_bytes(b"1234")
    return tmp_dir

bad_secret = qdc.prepare_drive_cache("qwen38_mxfp4", drive_root, required_bytes_override=1024, downloader_fn=dl_with_secret)

# 2. Brak miejsca przed pobraniem nie usuwa niczego
no_space = qdc.prepare_drive_cache(
    "qwen38_fp8",
    drive_root,
    free_bytes_probe=lambda p, req: {"ok": False, "free_bytes": 100, "required_with_margin": req, "error": "Brak miejsca (symulacja)."},
)

# 3. Wykrycie zmiany pliku (tampered SHA-256)
def dl_clean(repo_id, rev, tmp_dir):
    (tmp_dir / ".env.local").unlink(missing_ok=True)
    (tmp_dir / "config.json").write_text("{}", encoding="utf-8")
    (tmp_dir / "tokenizer.json").write_text("{}", encoding="utf-8")
    (tmp_dir / "weights.safetensors").write_bytes(b"GOOD")
    return tmp_dir

ok_dl = qdc.prepare_drive_cache("qwen38_awq", drive_root, required_bytes_override=1024, downloader_fn=dl_clean)
rev_dir = Path(ok_dl["drive_dir"])
(rev_dir / "weights.safetensors").write_bytes(b"CORRUPT")
tamper_chk = qdc.verify_cached_revision(rev_dir)

print(json.dumps({"bad_secret": bad_secret, "no_space": no_space, "tamper_chk": tamper_chk}))
`);

    expect((res.bad_secret as Record<string, unknown>).ok).toBe(false);
    expect((res.bad_secret as Record<string, unknown>).action).toBe("aborted_secret_detected");

    expect((res.no_space as Record<string, unknown>).ok).toBe(false);
    expect((res.no_space as Record<string, unknown>).action).toBe("aborted_insufficient_storage");

    expect((res.tamper_chk as Record<string, unknown>).valid).toBe(false);
    expect((res.tamper_chk as Record<string, unknown>).corrupt_files).toContain("weights.safetensors");
  });

  it("Python qwen38_gpu_selftest.py --dry-run zwraca UNVERIFIED_NEEDS_LIVE_GPU z 12 testami (rozdzielając tekst i vision)", () => {
    const out = execFileSync("python3", ["scripts/qwen38_gpu_selftest.py", "--dry-run"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
    });
    const parsed = JSON.parse(out.trim()) as {
      ok: boolean;
      status: string;
      probes_total: number;
      results: Array<{ probe: string; modality: string }>;
    };
    expect(parsed.status).toBe("UNVERIFIED_NEEDS_LIVE_GPU");
    expect(parsed.ok).toBe(false);
    expect(parsed.probes_total).toBe(12);
    expect(parsed.results.some((r) => r.modality === "text")).toBe(true);
    expect(parsed.results.some((r) => r.modality === "vision")).toBe(true);
  });

  it("notebooki Colab zachowują poprawny JSON, cache Qwen3.8 na Drive + staging /content, chmod 0o600 oraz brak wymuszonego OAuth na telefonie", () => {
    const mainNbRaw = fs.readFileSync(path.join(REPO_ROOT, "JARVIS_LIVE_COLAB.ipynb"), "utf8");
    const phoneNbRaw = fs.readFileSync(path.join(REPO_ROOT, "JARVIS_COLAB_LIVE_PHONE.ipynb"), "utf8");
    const mainNb = JSON.parse(mainNbRaw) as { cells: unknown[] };
    const phoneNb = JSON.parse(phoneNbRaw) as { cells: unknown[] };
    expect(Array.isArray(mainNb.cells) && mainNb.cells.length).toBeGreaterThan(3);
    expect(Array.isArray(phoneNb.cells) && phoneNb.cells.length).toBeGreaterThanOrEqual(2);

    expect(mainNbRaw).toContain("QWEN38_DRIVE_MODELS_DIR");
    expect(mainNbRaw).toContain("QWEN38_LOCAL_STAGE_DIR");
    expect(mainNbRaw).toContain("RedHatAI/Qwen3.8-27B-MXFP4");
    expect(mainNbRaw).toContain("Qwen/Qwen3.8-27B-FP8");

    expect(phoneNbRaw).toContain("ENABLE_QWEN38_DRIVE_MODEL_CACHE = False");
    expect(phoneNbRaw).toContain("stage_drive_model_to_local_content");
    expect(phoneNbRaw).toContain("0o600");
    expect(phoneNbRaw).toContain("RedHatAI/Qwen3.8-27B-MXFP4");
    expect(phoneNbRaw).not.toMatch(/AIza[0-9A-Za-z_-]{20,}/);
  });
});
