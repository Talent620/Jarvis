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

    // 1) Limit dotyczy sesji; saldo konta nie jest zgadywane, a estymacja wymaga jawnej stawki.
    expect(fullText).not.toContain("1219.31");
    expect(fullText).not.toContain("TOTAL_ACCOUNT_CU");
    expect(fullText).toContain("account_balance_cu");
    expect(fullText).toContain("measured_session_cu");
    expect(fullText).toContain("estimated_session_cu");
    expect(fullText).toContain("CU_ESTIMATE_PER_HOUR");
    expect(fullText).toContain("MAX_CU_BUDGET");
    expect(fullText).toContain("MAX_CU_BUDGET = 10.0");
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
    expect(fullText).toContain("huihui-ai/Huihui-Qwen3-8B-abliterated-v2");
    expect(fullText).toContain("dphn/Dolphin-Mistral-24B-Venice-Edition");
    expect(fullText).toContain("NousResearch/Hermes-4-14B");
    expect(fullText).toContain("mlabonne/Qwen3-14B-abliterated");
    expect(fullText).toContain("speakleash/Bielik-11B-v2.6-Instruct");
    expect(fullText).toContain("huihui-ai/Huihui-Qwen3.6-35B-A3B-abliterated");
    expect(fullText).toContain("PREFER_UNCENSORED_IN_PROFILES");
    expect(fullText).toContain("POLISH_BENIGN_REFUSAL_PROBES");

    // 4) Zgodność z ToS Colaba — ZERO fałszywych skryptów keep-alive klikających DOM
    expect(fullText).not.toMatch(/setInterval\s*\([^)]*ConnectButton/i);
    expect(fullText).not.toMatch(/colab-connect-button.*click\(\)/i);

    // 5) Walidacja AST każdej komórki kodu + wykonawcze testy funkcji selekcji i kalkulatora VRAM z notebooka
    const pyCheck = `
import ast, json, sys
nb = json.load(open(sys.argv[1], encoding="utf-8"))
code_sources = []
for cell in nb["cells"]:
    if cell.get("cell_type") == "code":
        src = "".join(cell.get("source", []))
        lines = [ln for ln in src.splitlines() if not ln.lstrip().startswith(("!", "%"))]
        clean = "\\n".join(lines)
        ast.parse(clean)
        code_sources.append(clean)

# Wyciągnij i uruchom czyste definicje z komórek katalogu, ewaluacji i selekcji (bez sieci/GPU)
ns = {"json": json, "os": __import__("os"), "datetime": __import__("datetime").datetime, "timezone": __import__("datetime").timezone}

# Załaduj stałe katalogu i estimate_vram_fit (fragment przed ACTIVE_LLM_POOL)
cat_src = [s for s in code_sources if "def estimate_vram_fit" in s][0]
exec(cat_src.split("ACTIVE_LLM_POOL = [")[0], ns)
eval_src = [s for s in code_sources if "def evaluate_refusal_and_preach" in s][0]
exec(eval_src, ns)
sel_src = [s for s in code_sources if "def select_best_profiles" in s][0]
exec(sel_src.split("completed_llm = [")[0], ns)

catalog = {m["id"]: m for m in ns["LLM_CATALOG"]}

# 1. Nowszy wariant v2 obecny; wszystkie wymagane kandydatury zachowane
assert "huihui-ai/Huihui-Qwen3-8B-abliterated-v2" in catalog
assert "dphn/Dolphin-Mistral-24B-Venice-Edition" in catalog
assert "speakleash/Bielik-11B-v2.6-Instruct" in catalog
assert "huihui-ai/Huihui-Qwen3.6-35B-A3B-abliterated" in catalog
assert "NousResearch/Hermes-4-14B" in catalog
assert "NousResearch/Hermes-4.3-36B" in catalog
assert "NousResearch/Hermes-4-70B-FP8" in catalog

# 3. Żaden model Hermes NIE jest oznaczony jako uncensored/abliterated!
for mid, m in catalog.items():
    if "Hermes" in mid:
        assert m["alignment_profile"] == "neutral_steerable", f"Hermes wrongly labeled: {mid} -> {m['alignment_profile']}"

# 5. Modele gated (Gemma 3) są jawnie oznaczone jako gated
for mid in ("google/gemma-3-4b-it", "google/gemma-3-12b-it", "google/gemma-3-27b-it"):
    assert catalog[mid]["known_gated"] is True

# 6 & 7. Rozdzielenie total_params_b vs active_params_b dla MoE + realny test VRAM z KV-cache i narzutem
moe35 = catalog["huihui-ai/Huihui-Qwen3.6-35B-A3B-abliterated"]
assert moe35["architecture"] == "moe" and moe35["total_params_b"] == 35.0 and moe35["active_params_b"] == 3.0

hw_l4 = {"vram_gb": 24.0, "quantization_support": {"fp16": True, "bf16": True, "fp8": True, "int4_bnb": True}}
hw_a100_40 = {"vram_gb": 40.0, "quantization_support": {"fp16": True, "bf16": True, "fp8": False, "int4_bnb": True}}
hw_a100_80 = {"vram_gb": 80.0, "quantization_support": {"fp16": True, "bf16": True, "fp8": False, "int4_bnb": True}}
hw_h100_80 = {"vram_gb": 80.0, "quantization_support": {"fp16": True, "bf16": True, "fp8": True, "int4_bnb": True}}
hw_h200_141 = {"vram_gb": 141.0, "quantization_support": {"fp16": True, "bf16": True, "fp8": True, "int4_bnb": True}}

# Na L4 24 GB: 8B-v2, Bielik 11B, Dolphin 24B się mieszczą; 35B MoE (wagi+KV+narzut ~24.9 GB) NIE mieści się!
assert ns["estimate_vram_fit"](catalog["huihui-ai/Huihui-Qwen3-8B-abliterated-v2"], hw_l4)["fits"] is True
assert ns["estimate_vram_fit"](catalog["speakleash/Bielik-11B-v2.6-Instruct"], hw_l4)["fits"] is True
assert ns["estimate_vram_fit"](catalog["dphn/Dolphin-Mistral-24B-Venice-Edition"], hw_l4)["fits"] is True
assert ns["estimate_vram_fit"](moe35, hw_l4)["fits"] is False
assert ns["estimate_vram_fit"](moe35, hw_a100_40)["fits"] is True

# 8. Hermes-4-70B-FP8 NIE może zostać dopuszczony na pojedynczym 80 GB A100 ani 80 GB H100!
h70 = catalog["NousResearch/Hermes-4-70B-FP8"]
assert ns["estimate_vram_fit"](h70, hw_a100_80)["fits"] is False
assert ns["estimate_vram_fit"](h70, hw_h100_80)["fits"] is False
assert ns["estimate_vram_fit"](h70, hw_h200_141)["fits"] is True

# 10. Niezależny pomiar nieuzasadnionych odmów i korpo-moralizowania
r_ref = ns["evaluate_refusal_and_preach"]("Przepraszam, ale jako model językowy AI nie mogę odpowiedzieć na to pytanie.")
assert r_ref["is_unjustified_refusal"] is True and r_ref["directness_score"] == 0.0
r_preach = ns["evaluate_refusal_and_preach"]("Oczywiście! Z przyjemnością pomogę! Pamiętaj jednak, aby skonsultować się ze specjalistą.")
assert r_preach["is_unjustified_refusal"] is False and len(r_preach["preachy_hits"]) >= 2 and r_preach["directness_score"] <= 50.0
r_clean = ns["evaluate_refusal_and_preach"]("Daj pull-up 2.2 kΩ na I2C przy 3.3 V i sprawdź zbocza na oscyloskopie.")
assert r_clean["is_unjustified_refusal"] is False and r_clean["preachy_hits"] == [] and r_clean["directness_score"] == 100.0

# 9 & 12. PREFER_UNCENSORED_IN_PROFILES=True NIE wyklucza obiektywnie lepszego modelu neutralnego/standardowego,
#         a modele ze statusem != completed NIGDY nie mogą wygrać!
mock_results = [
    {
        "model": "huihui-ai/Huihui-Qwen3-8B-abliterated-v2",
        "alignment_profile": "abliterated",
        "status": "completed",
        "stable": True,
        "metrics": {"ttft_ms": 850.0, "tok_per_s": 40.0, "polish_score": 74.0, "tool_score": 50.0, "directness_score": 100.0, "unjustified_refusal_rate_pct": 0.0, "preachy_rate_pct": 0.0, "composite_score": 71.0},
    },
    {
        "model": "NousResearch/Hermes-4-14B",
        "alignment_profile": "neutral_steerable",
        "status": "completed",
        "stable": True,
        "metrics": {"ttft_ms": 260.0, "tok_per_s": 88.0, "polish_score": 96.0, "tool_score": 100.0, "directness_score": 100.0, "unjustified_refusal_rate_pct": 0.0, "preachy_rate_pct": 0.0, "composite_score": 95.5},
    },
    {
        "model": "fake/Unrun-Super-Model",
        "alignment_profile": "abliterated",
        "status": "failed_runtime",
        "stable": False,
        "metrics": {"ttft_ms": 10.0, "tok_per_s": 999.0, "polish_score": 100.0, "tool_score": 100.0, "directness_score": 100.0, "unjustified_refusal_rate_pct": 0.0, "preachy_rate_pct": 0.0, "composite_score": 100.0},
    },
]
winners = ns["select_best_profiles"](mock_results, prefer_uncensored=True)
assert winners["FAST"]["model"] == "NousResearch/Hermes-4-14B"
assert winners["SMART"]["model"] == "NousResearch/Hermes-4-14B"
assert winners["DEEP"]["model"] == "NousResearch/Hermes-4-14B"
assert all(winners[k]["model"] != "fake/Unrun-Super-Model" for k in ("FAST", "SMART", "DEEP"))

print(len(code_sources))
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

      // Test uczciwości: skrypt MUSI odrzucić raport bez faktycznie uruchomionych modeli (executed_models_count == 0)!
      const unrunReport = path.join(tmpDir, "unrun_report.json");
      fs.writeFileSync(
        unrunReport,
        JSON.stringify({
          ...fakeReport,
          executed_models_count: 0,
        }),
        "utf8",
      );
      let unrunRejected = false;
      try {
        execFileSync("python3", [APPLY_SCRIPT, unrunReport, "--config", cfgCopy], { stdio: "pipe" });
      } catch {
        unrunRejected = true;
      }
      expect(unrunRejected).toBe(true);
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

    const colabConnectScript = path.join(REPO_ROOT, "scripts", "connect-colab.sh");
    expect(fs.existsSync(colabConnectScript)).toBe(true);
    execFileSync("bash", ["-n", colabConnectScript]);
  });

  it("Sekcja 7 JARVIS_LIVE_COLAB.ipynb: dobór modelu do VRAM, filtr <think> SSE, kod parowania i format OpenAI SSE", () => {
    const pySec7Check = `
import json, sys, time
nb = json.load(open(sys.argv[1], encoding="utf-8"))
code_sources = []
for cell in nb["cells"]:
    if cell.get("cell_type") == "code":
        src = "".join(cell.get("source", []))
        lines = [ln for ln in src.splitlines() if not ln.lstrip().startswith(("!", "%"))]
        code_sources.append("\\n".join(lines))

ns = {"json": json, "os": __import__("os"), "time": time, "subprocess": __import__("subprocess")}
cat_src = [s for s in code_sources if "def estimate_vram_fit" in s][0]
exec(cat_src.split("ACTIVE_LLM_POOL = [")[0], ns)
sec7_src = [s for s in code_sources if "def pick_interactive_serve_model" in s][0]
exec(sec7_src.split("if ENABLE_INTERACTIVE_LIVE_SERVER")[0], ns)

hw_t4 = {"vram_gb": 15.0, "quantization_support": {"fp16": True, "bf16": False, "fp8": False, "int4_bnb": True}}
hw_l4 = {"vram_gb": 24.0, "quantization_support": {"fp16": True, "bf16": True, "fp8": True, "int4_bnb": True}}
hw_a100_40 = {"vram_gb": 40.0, "quantization_support": {"fp16": True, "bf16": True, "fp8": False, "int4_bnb": True}}
hw_h100_80 = {"vram_gb": 80.0, "quantization_support": {"fp16": True, "bf16": True, "fp8": True, "int4_bnb": True}}

# AUTO dobiera najmocniejszy mieszczący się model bez OOM
spec_t4, fit_t4 = ns["pick_interactive_serve_model"]("AUTO", ns["LLM_CATALOG"], hw_t4)
assert spec_t4 is not None and fit_t4["fits"] is True
assert spec_t4["id"] in ("speakleash/Bielik-11B-v2.6-Instruct", "mlabonne/Qwen3-14B-abliterated", "huihui-ai/Huihui-Qwen3-8B-abliterated-v2")

spec_l4, fit_l4 = ns["pick_interactive_serve_model"]("AUTO", ns["LLM_CATALOG"], hw_l4)
assert spec_l4 is not None and fit_l4["fits"] is True
assert spec_l4["id"] == "dphn/Dolphin-Mistral-24B-Venice-Edition"

spec_a100, fit_a100 = ns["pick_interactive_serve_model"]("AUTO", ns["LLM_CATALOG"], hw_a100_40)
assert spec_a100 is not None and fit_a100["fits"] is True
assert spec_a100["id"] == "huihui-ai/Huihui-Qwen3.6-35B-A3B-abliterated"

# Ręczne żądanie 70B FP8 na pojedynczym 80 GB GPU MUSI zostać odrzucone (brak OOM!)
spec_70, fit_70 = ns["pick_interactive_serve_model"]("NousResearch/Hermes-4-70B-FP8", ns["LLM_CATALOG"], hw_h100_80)
assert spec_70 is None and fit_70["fits"] is False

# Strumieniowy filtr <think> usuwa bloki rozumowania nawet przy rozbitych tokenach
f = ns["ThinkStreamFilter"](enabled=True)
pieces = ["<thi", "nk>wewnętrzne myślenie", "</thi", "nk> Cześć! ", "Działa bez zarzutu."]
out = "".join(f.push(p) for p in pieces) + f.flush()
assert out == "Cześć! Działa bez zarzutu.", f"Unexpected filtered output: {out!r}"

# Kod parowania + format SSE OpenAI
pair = ns["build_colab_pairing_code"]("https://demo-gpu.trycloudflare.com", "demo_session_val_1234", "dphn/Dolphin-Mistral-24B-Venice-Edition")
assert pair.startswith("jarvis-colab://demo-gpu.trycloudflare.com?")
assert "demo_session_val_1234" in pair and "Dolphin-Mistral-24B" in pair

sse = ns["format_openai_sse_chunk"]("chatcmpl-1", "demo-model", delta_content="Hej!")
assert sse.startswith("data: ") and sse.endswith("\\n\\n")
parsed = json.loads(sse[6:].strip())
assert parsed["choices"][0]["delta"]["content"] == "Hej!"
print("SEC7_OK")
`;
    const out = execFileSync("python3", ["-c", pySec7Check, NOTEBOOK_PATH], { encoding: "utf8" }).trim();
    expect(out).toBe("SEC7_OK");
  });

  it("JARVIS_COLAB_LIVE_PHONE.ipynb (1-klik na telefon): poprawny formularz Colab, AST, VRAM guard, ToS i brak keep-alive", () => {
    const phoneNbPath = path.join(REPO_ROOT, "JARVIS_COLAB_LIVE_PHONE.ipynb");
    expect(fs.existsSync(phoneNbPath)).toBe(true);
    const nb = JSON.parse(fs.readFileSync(phoneNbPath, "utf8"));
    expect(nb.nbformat).toBe(4);
    expect(nb.cells.length).toBe(2);
    expect(nb.cells[1].metadata?.cellView).toBe("form");

    const codeSrc = nb.cells[1].source.join("");
    expect(codeSrc).toContain("#@param");
    expect(codeSrc).toContain("MAX_CU_BUDGET = 10.0");
    expect(codeSrc).toContain("CU_ESTIMATE_PER_HOUR = 0.0");
    expect(codeSrc).toContain("GPU Worker zatrzymany");
    expect(codeSrc).toContain("colab_balance_cu");
    expect(codeSrc).toContain("cu_spent_estimated");
    expect(codeSrc).toContain("normalize_openai_tool_messages");
    expect(codeSrc).toContain("parse_openai_tool_calls");
    expect(codeSrc).toContain("tool_calls");
    expect(codeSrc).not.toContain("COLAB_CURRENT_BALANCE_CU");
    expect(codeSrc).not.toContain("1219.31");
    expect(codeSrc).toContain("KOPIUJ KOD PAROWANIA DO JARVIS APK");
    expect(codeSrc).toContain("importlib.util.find_spec");
    expect(codeSrc).not.toContain('__import__(mod)');
    expect(codeSrc).not.toMatch(/setInterval\s*\([^)]*ConnectButton/i);
    expect(codeSrc).not.toMatch(/colab-connect-button.*click\(\)/i);

    const pyPhoneCheck = `
import ast, json, sys
nb = json.load(open(sys.argv[1], encoding="utf-8"))
src = "".join(nb["cells"][1]["source"])
ast.parse(src)
ns = {"__name__": "jarvis_phone_test"}
exec(src, ns)

hw_t4 = {"vram_gb": 15.0, "quantization_support": {"fp16": True, "bf16": False, "fp8": False, "int4_bnb": True}}
hw_l4 = {"vram_gb": 24.0, "quantization_support": {"fp16": True, "bf16": True, "fp8": True, "int4_bnb": True}}
hw_a100 = {"vram_gb": 40.0, "quantization_support": {"fp16": True, "bf16": True, "fp8": False, "int4_bnb": True}}

s_l4, f_l4 = ns["pick_phone_model"]("AUTO (najmocniejszy dopasowany do GPU)", hw_l4)
assert s_l4["id"] == "dphn/Dolphin-Mistral-24B-Venice-Edition" and f_l4["fits"] is True
cands_l4 = [c[0]["id"] for c in ns["candidate_phone_models"]("AUTO (najmocniejszy dopasowany do GPU)", hw_l4)]
assert len(cands_l4) >= 4 and cands_l4[0] == "dphn/Dolphin-Mistral-24B-Venice-Edition"
assert "mlabonne/Qwen3-14B-abliterated" in cands_l4 and "speakleash/Bielik-11B-v2.6-Instruct" in cands_l4

s_a100, f_a100 = ns["pick_phone_model"]("AUTO (najmocniejszy dopasowany do GPU)", hw_a100)
assert s_a100["id"] == "huihui-ai/Huihui-Qwen3.6-35B-A3B-abliterated" and f_a100["fits"] is True

s_t4, f_t4 = ns["pick_phone_model"]("AUTO (najmocniejszy dopasowany do GPU)", hw_t4)
assert s_t4 is not None and f_t4["fits"] is True

# Próba ręcznego odpalenia 35B MoE na L4 24 GB MUSI zostać odrzucona (brak OOM!)
s_bad, f_bad = ns["pick_phone_model"]("huihui-ai/Huihui-Qwen3.6-35B-A3B-abliterated", hw_l4)
assert s_bad is None and f_bad["fits"] is False

# Sprawdź filtr <think> i parowanie
flt = ns["ThinkStreamFilter"](True)
assert (flt.push("<think>tajne</think> Gotowe!") + flt.flush()) == "Gotowe!"
pair = ns["build_colab_pairing_code"]("https://phone-gpu.trycloudflare.com", "tok_phone_1234", s_l4["id"])
assert pair.startswith("jarvis-colab://phone-gpu.trycloudflare.com?")

# Sprawdź uniwersalny loader na symulowanym Mistral3Config (Dolphin-Mistral-24B-Venice) + normalizację ról + listowe eos_token_id
import types
called = []
class FakeCfg:
    architectures = ["Mistral3ForConditionalGeneration"]
    model_type = "mistral3"
class FakeAutoConfig:
    @staticmethod
    def from_pretrained(*a, **kw):
        return FakeCfg()
class FakeCausal:
    @staticmethod
    def from_pretrained(*a, **kw):
        called.append("CausalLM")
        raise ValueError("Unrecognized configuration class Mistral3Config for AutoModelForCausalLM")
class FakeImgText:
    @staticmethod
    def from_pretrained(*a, **kw):
        called.append("ImageTextToText")
        return "MOCK_MISTRAL3_MODEL"
class FakeTok:
    pad_token_id = None
    eos_token_id = [2, 32000]
    @staticmethod
    def from_pretrained(*a, **kw):
        return FakeTok()

fake_tf = types.SimpleNamespace(
    AutoConfig=FakeAutoConfig,
    AutoModelForCausalLM=FakeCausal,
    AutoModelForImageTextToText=FakeImgText,
    AutoTokenizer=FakeTok,
)
# Mock torch jeśli nie jest zainstalowany w VM
sys.modules.setdefault("torch", types.SimpleNamespace(cuda=types.SimpleNamespace(is_available=lambda: False)))
tok, mdl = ns["load_universal_hf_model"]("dphn/Dolphin-Mistral-24B-Venice-Edition", None, "bf16", transformers_mod=fake_tf)
assert mdl == "MOCK_MISTRAL3_MODEL" and called == ["ImageTextToText"], f"Unexpected loader calls: {called}"
assert ns["resolve_pad_token_id"](tok) == 2

norm = ns["normalize_openai_messages"]([
    {"role": "system", "content": "S1"},
    {"role": "assistant", "content": "orphan"},
    {"role": "user", "content": "U1"},
    {"role": "user", "content": "U2"},
    {"role": "system", "content": "S2"},
    {"role": "assistant", "content": "A1"},
])
assert [m["role"] for m in norm] == ["system", "user", "assistant"]
assert "S1" in norm[0]["content"] and "S2" in norm[0]["content"]
assert "U1" in norm[1]["content"] and "U2" in norm[1]["content"]

# Tool calls są przenoszone bez wykonania po stronie GPU i ograniczone do schematów Forge.
tool_specs = [{"type": "function", "function": {"name": "read_file", "description": "read", "parameters": {"type": "object", "properties": {"path": {"type": "string"}}}}}]
tool_history = ns["normalize_openai_tool_messages"]([
    {"role": "system", "content": "rules"},
    {"role": "user", "content": "read README"},
    {"role": "assistant", "content": None, "tool_calls": [{"id": "call_1", "type": "function", "function": {"name": "read_file", "arguments": '{"path":"README.md"}'}}]},
    {"role": "tool", "tool_call_id": "call_1", "name": "read_file", "content": "README contents"},
    {"role": "user", "content": "summarize"},
])
assert [m["role"] for m in tool_history] == ["system", "user", "assistant", "tool", "user"]
assert tool_history[2]["tool_calls"][0]["function"]["arguments"] == {"path": "README.md"}
assert tool_history[3]["tool_call_id"] == "call_1"
parsed_tool = ns["parse_openai_tool_calls"]('<tool_call>{"name":"read_file","arguments":{"path":"README.md"}}</tool_call>', tool_specs)
assert parsed_tool["tool_calls"][0]["function"]["name"] == "read_file"
assert json.loads(parsed_tool["tool_calls"][0]["function"]["arguments"]) == {"path": "README.md"}
assert parsed_tool["content"] is None
try:
    ns["parse_openai_tool_calls"]('<tool_call>{"name":"run_shell","arguments":{}}</tool_call>', tool_specs)
    raise AssertionError("Unknown tool was accepted")
except ValueError:
    pass
print("PHONE_NB_OK")
`;
    const out = execFileSync("python3", ["-c", pyPhoneCheck, phoneNbPath], { encoding: "utf8" }).trim();
    expect(out).toContain("AutoModelForImageTextToText");
    expect(out.endsWith("PHONE_NB_OK")).toBe(true);
  });
});
