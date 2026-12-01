// @vitest-environment node
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const REPO_ROOT = path.resolve(process.cwd());
const NOTEBOOK_PATH = path.join(REPO_ROOT, "JARVIS_LIVE_COLAB.ipynb");
const PROFILES_PATH = path.join(REPO_ROOT, "config", "voice_profiles.json");
const APPLY_SCRIPT = path.join(REPO_ROOT, "scripts", "apply_colab_benchmark.py");
const SERVICE_FILE = path.join(REPO_ROOT, "deploy", "systemd", "jarvis-live.service");
const INSTALL_SCRIPT = path.join(REPO_ROOT, "scripts", "install-live-service.sh");

describe("JARVIS LIVE — Colab Pro+ Notebook, voice_profiles.json & systemd assets", () => {
  it("JARVIS_LIVE_COLAB.ipynb ma poprawny schemat nbformat, poprawny AST Pythona i twardy bezpiecznik 120 CU", () => {
    expect(fs.existsSync(NOTEBOOK_PATH)).toBe(true);
    const nb = JSON.parse(fs.readFileSync(NOTEBOOK_PATH, "utf8"));
    expect(nb.nbformat).toBe(4);
    expect(Array.isArray(nb.cells)).toBe(true);
    expect(nb.cells.length).toBeGreaterThanOrEqual(12);

    const codeCells = nb.cells.filter((c: { cell_type: string }) => c.cell_type === "code");
    expect(codeCells.length).toBeGreaterThanOrEqual(8);

    const fullText = nb.cells
      .map((c: { source: string[] | string }) => (Array.isArray(c.source) ? c.source.join("") : String(c.source || "")))
      .join("\n");

    // 1) Twarda kontrola Compute Units (1219.31 CU saldo, limit 120 CU)
    expect(fullText).toContain("1219.31");
    expect(fullText).toContain("MAX_CU_BUDGET");
    expect(fullText).toContain("120");
    expect(fullText).toContain("ColabCUGuard");

    // 2) Montowanie Google Drive i zapis benchmark_report.json
    expect(fullText).toContain("drive.mount");
    expect(fullText).toContain("benchmark_report.json");

    // 3) Wymagane rodziny modeli + HuggingFace speech-to-speech + VibeVoice
    expect(fullText).toMatch(/Qwen/i);
    expect(fullText).toMatch(/Gemma/i);
    expect(fullText).toMatch(/GPT-OSS|gpt-oss/i);
    expect(fullText).toMatch(/Bielik/i);
    expect(fullText).toMatch(/Silero/i);
    expect(fullText).toMatch(/faster-whisper/i);
    expect(fullText).toMatch(/Piper/i);
    expect(fullText).toMatch(/ElevenLabs/i);
    expect(fullText).toMatch(/XTTS/i);
    expect(fullText).toMatch(/Chatterbox/i);
    expect(fullText).toContain("huggingface/speech-to-speech");
    expect(fullText).toContain("VibeVoice");
    expect(fullText).toContain("dphn/Dolphin-Mistral-24B-Venice-Edition");
    expect(fullText).toContain("NousResearch/Hermes-4-14B");
    expect(fullText).toContain("mlabonne/Qwen3-14B-abliterated");
    expect(fullText).toContain("speakleash/Bielik-11B-v2.6-Instruct");
    expect(fullText).toContain("PREFER_UNCENSORED_IN_PROFILES");

    // 4) Zgodność z ToS Colaba — ZERO fałszywych skryptów keep-alive klikających DOM
    expect(fullText).not.toMatch(/setInterval\s*\([^)]*ConnectButton/i);
    expect(fullText).not.toMatch(/colab-connect-button.*click\(\)/i);

    // 5) Walidacja AST każdej komórki kodu w prawdziwym Pythonie 3
    const pyCheck = `
import ast, json, sys
nb = json.load(open(sys.argv[1], encoding="utf-8"))
count = 0
for idx, cell in enumerate(nb["cells"]):
    if cell.get("cell_type") == "code":
        src = "".join(cell.get("source", []))
        lines = [ln for ln in src.splitlines() if not ln.lstrip().startswith(("!", "%"))]
        ast.parse("\\n".join(lines))
        count += 1
print(count)
`;
    const parsedCount = Number(execFileSync("python3", ["-c", pyCheck, NOTEBOOK_PATH], { encoding: "utf8" }).trim());
    expect(parsedCount).toBe(codeCells.length);
  });

  it("config/voice_profiles.json zawiera działające profile FAST/SMART/DEEP i bezpieczne domyślne ustawienia lokalne", () => {
    const cfg = JSON.parse(fs.readFileSync(PROFILES_PATH, "utf8"));
    expect(cfg.schema_version).toBe("1.0.0");
    expect(cfg.profiles.FAST).toBeDefined();
    expect(cfg.profiles.SMART).toBeDefined();
    expect(cfg.profiles.DEEP).toBeDefined();
    expect(cfg.profiles.FAST.provider).toBe("ollama");
    expect(cfg.profiles.FAST.endpoint).toContain("127.0.0.1");
    expect(cfg.vad.sample_rate).toBe(16000);
    expect(cfg.tts.sample_rate).toBe(24000);
    expect(cfg.colab_benchmark.cu_budget_limit).toBe(120);
  });

  it("scripts/apply_colab_benchmark.py aktualizuje FAST/SMART/DEEP, tworzy backup, zachowuje fallback i odrzuca sekrety", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "jarvis-live-bench-"));
    try {
      const cfgCopy = path.join(tmpDir, "voice_profiles.json");
      fs.copyFileSync(PROFILES_PATH, cfgCopy);

      const fakeReport = {
        generated_at: "2026-12-01T10:00:00Z",
        hardware: { gpu_name: "NVIDIA A100-SXM4-40GB", vram_gb: 40.0 },
        cu_budget: { spent_cu: 18.4, limit_cu: 120.0 },
        selected_profiles: {
          FAST: {
            provider: "openai_compatible",
            model: "Qwen/Qwen3-8B-AWQ",
            ttft_ms: 210,
            tok_per_s: 95.4,
            polish_score: 9.2,
          },
          SMART: {
            provider: "openai_compatible",
            model: "speakleash/Bielik-11B-v2.3-Instruct",
            ttft_ms: 340,
            tok_per_s: 72.1,
            polish_score: 9.6,
          },
          DEEP: {
            provider: "openai_compatible",
            model: "Qwen/Qwen3-32B-AWQ",
            ttft_ms: 520,
            tok_per_s: 41.8,
            polish_score: 9.7,
          },
        },
        asr: { recommended_model: "large-v3-turbo", latency_ms: 190 },
        tts: { recommended_engine: "piper_local", piper_voice: "pl_PL-darkman-medium" },
      };
      const reportPath = path.join(tmpDir, "benchmark_report.json");
      fs.writeFileSync(reportPath, JSON.stringify(fakeReport, null, 2), "utf8");

      const out = execFileSync(
        "python3",
        [APPLY_SCRIPT, reportPath, "--config", cfgCopy],
        { encoding: "utf8" },
      );
      expect(out).toContain("Qwen/Qwen3-8B-AWQ");
      expect(fs.existsSync(`${cfgCopy}.bak`)).toBe(true);

      const updated = JSON.parse(fs.readFileSync(cfgCopy, "utf8"));
      expect(updated.profiles.FAST.model).toBe("Qwen/Qwen3-8B-AWQ");
      expect(updated.profiles.SMART.model).toBe("speakleash/Bielik-11B-v2.3-Instruct");
      expect(updated.profiles.DEEP.model).toBe("Qwen/Qwen3-32B-AWQ");
      // Lokalny fallback Ollama ZAWSZE zachowany!
      expect(updated.profiles.FAST.fallback_provider).toBe("ollama");
      expect(updated.colab_benchmark.imported).toBe(true);
      expect(updated.colab_benchmark.gpu_name).toBe("NVIDIA A100-SXM4-40GB");

      // Test bezpieczeństwa: skrypt MUSI odrzucić raport zawierający wyciekły klucz API!
      const badReport = path.join(tmpDir, "bad_report.json");
      const syntheticSecret = `${"sk"}-${"proj"}-${"9".repeat(30)}`;
      fs.writeFileSync(
        badReport,
        JSON.stringify({
          ...fakeReport,
          selected_profiles: {
            ...fakeReport.selected_profiles,
            FAST: { model: syntheticSecret },
          },
        }),
        "utf8",
      );
      let failed = false;
      try {
        execFileSync("python3", [APPLY_SCRIPT, badReport, "--config", cfgCopy], { stdio: "pipe" });
      } catch {
        failed = true;
      }
      expect(failed).toBe(true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("pliki usługi systemd i skryptu instalacyjnego są obecne, poprawne i wiążą się wyłącznie z 127.0.0.1", () => {
    const svc = fs.readFileSync(SERVICE_FILE, "utf8");
    expect(svc).toContain("JARVIS_LIVE_HOST=127.0.0.1");
    expect(svc).toMatch(/Restart=(?:always|on-failure)/);
    expect(svc).toContain("WantedBy=default.target");
    expect(svc).toContain("live-voice/server.mjs");

    const script = fs.readFileSync(INSTALL_SCRIPT, "utf8");
    expect(script).toContain("systemctl --user");
    expect(script).toContain("--uninstall");
    expect(script).toContain("--status");
    execFileSync("bash", ["-n", INSTALL_SCRIPT]);
  });
});
