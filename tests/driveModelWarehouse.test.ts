import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { store } from "../src/lib/store";
import { disconnectColab } from "../src/lib/colabConnect";
import {
  DRIVE_WAREHOUSE_CATALOG,
  WAREHOUSE_CATEGORIES,
  fetchDriveWarehouseStatus,
  filterWarehouseByGpu,
  summarizeWarehouseDiskGb,
} from "../src/lib/driveWarehouse";

const COLAB_URL = "https://warehouse-live-test.trycloudflare.com";
const COLAB_TOKEN = "jvs_wh_tok_1234567890";

describe("Central Google Drive AI Model Warehouse (non-GPU config, SHA256, resume, HF cache recovery & UI API)", () => {
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    store.setSettings({
      provider: "auto",
      model: "auto",
      modalUrl: "",
      keys: { ...store.settings.keys, modal: "" },
    });
  });

  afterEach(async () => {
    globalThis.fetch = origFetch;
    vi.restoreAllMocks();
    await disconnectColab();
  });

  it("Python warehouse manager passes full non-GPU verification: layout, manifest, SHA256 tamper detection, HF cache recovery, resume without re-download, and 3-tier loader", () => {
    const scriptPath = resolve(process.cwd(), "scripts/drive_model_warehouse.py");
    const pyCheck = `
import hashlib, importlib.util, json, os, tempfile
from pathlib import Path

spec = importlib.util.spec_from_file_location("wh", ${JSON.stringify(scriptPath)})
wh = importlib.util.module_from_spec(spec)
spec.loader.exec_module(wh)

with tempfile.TemporaryDirectory() as td:
    drive_root = Path(td) / "MyDrive" / "JARVIS_AI_MODELS"
    hf_cache = Path(td) / "hf_cache"

    # 1. Directory layout + manifest + checksums + gpu_profiles
    dirs = wh.ensure_warehouse_layout(drive_root)
    for sub in ("general_chat", "coding", "image_generation", "video", "configs", "logs"):
        assert (drive_root / sub).is_dir(), sub
    assert (drive_root / "manifest.json").is_file()
    assert (drive_root / "checksums.json").is_file()
    assert (drive_root / "configs" / "gpu_profiles.json").is_file()

    # 2. GPU selection L4 (22.49 GB) vs A100 (40 GB)
    l4_models = wh.select_models_for_gpu("L4")
    a100_models = wh.select_models_for_gpu("A100")
    assert all(m["est_vram_gb"] <= 22.49 for m in l4_models), l4_models
    assert any("Qwen3-Coder-30B-A3B" in m["model_id"] for m in l4_models), l4_models
    assert any("Qwen3-Coder-Next" in m["model_id"] for m in a100_models), a100_models
    assert any("Wan2.2-TI2V-5B" in m["model_id"] for m in a100_models), a100_models

    # 3. HF cache recovery without deleting original cache + SHA256 verification
    dolphin_entry = next(m for m in wh.WAREHOUSE_CATALOG if m["id"] == "general_chat_dolphin_24b")
    snap = hf_cache / "hub" / "models--dphn--Dolphin-Mistral-24B-Venice-Edition" / "snapshots" / "337ce042026e5982"
    snap.mkdir(parents=True)
    w_bytes = b"SAFE_TENSORS_MOCK_PAYLOAD_" * 4096
    (snap / "model-00001-of-00010.safetensors").write_bytes(w_bytes)
    (snap / "config.json").write_text('{"architectures":["Mistral3ForConditionalGeneration"]}', encoding="utf-8")

    # Simulate an interrupted partial file (.part) on Drive before recovery -> must resume cleanly!
    dst_dir = wh.model_target_dir(drive_root, dolphin_entry)
    dst_dir.mkdir(parents=True)
    (dst_dir / "model-00001-of-00010.safetensors.part").write_bytes(w_bytes[:1024])

    rec1 = wh.recover_from_hf_cache(drive_root, dolphin_entry, hf_cache)
    assert rec1["recovered"] is True, rec1
    assert rec1["record"]["status"] == "verified"
    assert rec1["record"]["revision"] == "337ce042026e5982"
    # Original HF cache must still exist (never deleted automatically!)
    assert (snap / "model-00001-of-00010.safetensors").is_file()
    # Final recovered file must match exact SHA256
    expected_sha = hashlib.sha256(w_bytes).hexdigest()
    actual_sha = wh.compute_file_sha256(dst_dir / "model-00001-of-00010.safetensors")
    assert actual_sha == expected_sha, (actual_sha, expected_sha)

    # 4. Second sync skips already-verified model (zero re-download!)
    sync2 = wh.sync_model_to_warehouse(drive_root, dolphin_entry, hf_cache_dir=hf_cache)
    assert sync2["action"] == "skipped_verified", sync2

    # 5. 3-tier automatic loader resolves Google Drive FIRST, then local HF cache, then Hub
    src_drive = wh.resolve_best_model_source("dphn/Dolphin-Mistral-24B-Venice-Edition", drive_root, hf_cache)
    assert src_drive["source"] == "google_drive" and src_drive["verified"] is True, src_drive

    flux_snap = hf_cache / "hub" / "models--black-forest-labs--FLUX.2-klein-4B" / "snapshots" / "c341e7b"
    flux_snap.mkdir(parents=True)
    (flux_snap / "model_index.json").write_text("{}", encoding="utf-8")
    src_hf = wh.resolve_best_model_source("black-forest-labs/FLUX.2-klein-4B", drive_root, hf_cache)
    assert src_hf["source"] == "colab_hf_cache", src_hf

    src_hub = wh.resolve_best_model_source("Wan-AI/Wan2.2-TI2V-5B-Diffusers", drive_root, hf_cache)
    assert src_hub["source"] == "huggingface_hub", src_hub

    # 6. Tamper detection: corrupting 1 byte fails SHA256 verification immediately
    corrupt_path = dst_dir / "config.json"
    corrupt_path.write_text('{"corrupted":true}', encoding="utf-8")
    bad_check = wh.verify_model_integrity(drive_root, "general_chat_dolphin_24b")
    assert bad_check["ok"] is False and bad_check["status"] == "corrupted", bad_check

    # 7. Free-space check helper returns positive numbers
    sp = wh.check_free_space_gb(drive_root)
    assert sp["total_gb"] > 0 and sp["free_gb"] >= 0, sp

print("OK_WAREHOUSE_PYTHON_VERIFIED")
`;
    const out = execFileSync("python3", ["-c", pyCheck], { encoding: "utf8" });
    expect(out).toContain("OK_WAREHOUSE_PYTHON_VERIFIED");
  });

  it("both Colab notebooks (JARVIS_DRIVE_MODEL_WAREHOUSE.ipynb & JARVIS_COLAB_LIVE_PHONE.ipynb) have valid Python AST and zero hardcoded HF tokens", () => {
    for (const fname of ["JARVIS_DRIVE_MODEL_WAREHOUSE.ipynb", "JARVIS_COLAB_LIVE_PHONE.ipynb"]) {
      const nbPath = resolve(process.cwd(), fname);
      const raw = readFileSync(nbPath, "utf8");
      expect(raw).not.toMatch(/hf_[A-Za-z0-9]{20,}/);
      const nb = JSON.parse(raw) as { cells: Array<{ cell_type: string; source: string[] | string }> };
      const code = nb.cells
        .filter((c) => c.cell_type === "code")
        .map((c) => (Array.isArray(c.source) ? c.source.join("") : c.source))
        .join("\n");
      expect(code).toContain("JARVIS_AI_MODELS");
      const out = execFileSync(
        "python3",
        [
          "-c",
          `import ast, json; nb=json.load(open(${JSON.stringify(nbPath)}, encoding='utf-8')); [ast.parse('\\n'.join('' if l.lstrip().startswith(('!','%')) else l for l in (''.join(c['source']) if isinstance(c['source'], list) else c['source']).splitlines()), filename=${JSON.stringify(fname)}) for c in nb['cells'] if c['cell_type']=='code']; print('AST_OK')`,
        ],
        { encoding: "utf8" },
      );
      expect(out).toContain("AST_OK");
    }
  });

  it("UI driveWarehouse.ts merges live GET /api/warehouse manifest, filters L4 vs A100 profiles, and calculates disk requirements", async () => {
    expect(WAREHOUSE_CATEGORIES.map((c) => c.id)).toEqual([
      "general_chat",
      "coding",
      "image_generation",
      "video",
    ]);
    expect(DRIVE_WAREHOUSE_CATALOG.length).toBeGreaterThanOrEqual(5);

    store.setSettings({
      provider: "modal",
      model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
      modalUrl: `${COLAB_URL}/v1`,
      keys: { ...store.settings.keys, modal: COLAB_TOKEN },
    });

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input) === `${COLAB_URL}/api/warehouse`) {
        return new Response(
          JSON.stringify({
            ok: true,
            mounted: true,
            warehouse_root: "/content/drive/MyDrive/JARVIS_AI_MODELS",
            gpu: "NVIDIA A100-SXM4-40GB",
            vram_gb: 40.0,
            free_gb: 142.5,
            total_gb: 200.0,
            active_model: "dphn/Dolphin-Mistral-24B-Venice-Edition",
            manifest_models: {
              general_chat_dolphin_24b: {
                status: "verified",
                size_gb: 47.92,
                revision: "337ce042",
                sha256: "abc123",
                drive_relpath: "general_chat/dphn__Dolphin-Mistral-24B-Venice-Edition",
              },
              image_flux2_klein_4b: {
                status: "verified",
                size_gb: 14.88,
                revision: "c341e7b1",
                sha256: "def456",
                drive_relpath: "image_generation/black-forest-labs__FLUX.2-klein-4B",
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("{}", { status: 404 });
    }) as unknown as typeof fetch;

    const snap = await fetchDriveWarehouseStatus(3000);
    expect(snap.connected).toBe(true);
    expect(snap.mounted).toBe(true);
    expect(snap.detectedProfile).toBe("A100");
    expect(snap.freeGb).toBe(142.5);

    const dolphin = snap.models.find((m) => m.id === "general_chat_dolphin_24b");
    expect(dolphin?.downloaded).toBe(true);
    expect(dolphin?.active).toBe(true);
    expect(dolphin?.actualSizeGb).toBe(47.92);

    const l4Only = filterWarehouseByGpu(snap.models, "L4");
    expect(l4Only.every((m) => m.supportedGpus.includes("L4"))).toBe(true);
    expect(l4Only.some((m) => m.id === "coding_qwen3_coder_30b_l4")).toBe(true);
    expect(l4Only.some((m) => m.id === "coding_qwen3_coder_next_a100")).toBe(false);

    const a100All = filterWarehouseByGpu(snap.models, "A100");
    expect(a100All.some((m) => m.id === "coding_qwen3_coder_next_a100")).toBe(true);
    expect(a100All.some((m) => m.id === "video_wan22_ti2v_5b")).toBe(true);

    expect(summarizeWarehouseDiskGb(l4Only)).toBeGreaterThan(50);
  });
});
