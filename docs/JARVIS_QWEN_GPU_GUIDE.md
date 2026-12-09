# JARVIS v6.0 — Przewodnik GPU dla Qwen3.8-27B (L4 / A100)

> **WAŻNA ZASADA UCZCIWOŚCI SPRZĘTOWEJ:** Niniejsza maszyna robocza CI nie posiada fizycznego GPU NVIDIA (`nvidia-smi` niedostępne). Każda konfiguracja GPU oznaczona jako **`UNVERIFIED_NEEDS_LIVE_GPU`** nie była jeszcze uruchomiona na docelowym sprzęcie Colab i wymaga weryfikacji skryptem [`scripts/qwen38_gpu_selftest.py`](../scripts/qwen38_gpu_selftest.py).

---

## 1. Specyfikacja bazowa modelu

- **Repozytorium bazowe:** `https://huggingface.co/Qwen/Qwen3.8-27B`
- **Architektura:** `Qwen3_5ForConditionalGeneration` (64 warstwy, hybryda `16 x (3 x Gated DeltaNet + 1 x Gated Attention)`)
- **Kontekst natywny / YaRN:** 262 144 tokenów natywnie / do 1 048 576 przez YaRN
- **Wymagane wersje:** `vLLM >= 0.17.0`, `transformers >= 5.8.0`
- **Wymagane flagi vLLM:** `--enable-auto-tool-choice --tool-call-parser qwen3_coder --reasoning-parser qwen3 --enforce-eager`

---

## 2. Katalog wariantów i pochodzenie wag

| Klucz wariantu | Repozytorium HF | Pochodzenie | Format | Rozmiar dysku | Szacowany VRAM ładowania | Status sprzętowy |
|---|---|---|---|---|---|---|
| `qwen38_bf16` | `Qwen/Qwen3.8-27B` | `official` | `BF16` | ~51.75 GiB | ~58.0 GiB | `UNVERIFIED_NEEDS_LIVE_GPU` |
| `qwen38_fp8` | `Qwen/Qwen3.8-27B-FP8` | `official` | `FP8_BLOCK128` | ~28.75 GiB | ~32.5 GiB | `UNVERIFIED_NEEDS_LIVE_GPU` |
| `qwen38_mxfp4` | `RedHatAI/Qwen3.8-27B-MXFP4` | `community_quant` | `COMPRESSED_TENSORS_W4A4_MXFP4` | ~18.47 GiB | ~19.8 GiB | `UNVERIFIED_NEEDS_LIVE_GPU` |
| `qwen38_awq` | `nicosuter/Qwen3.8-27B-AWQ` | `community_quant` | `AWQ_W4A16_INT8_DELTANET` | ~20.07 GiB | ~21.5 GiB | `UNVERIFIED_NEEDS_LIVE_GPU` |
| `qwen38_awq_int4` | `cyankiwi/Qwen3.8-27B-AWQ-INT4` | `community_quant` | `AWQ_INT4` | ~19.57 GiB | ~21.0 GiB | `UNVERIFIED_NEEDS_LIVE_GPU` |
| `qwen38_gguf_q4` | `unsloth/Qwen3.8-27B-GGUF` | `community_quant` | `GGUF_UD_Q4_K_M` | ~15.43 GiB | ~16.8 GiB | `UNVERIFIED_NEEDS_LIVE_GPU` |

> Zewnętrzne kwanty (`RedHatAI`, `nicosuter`, `cyankiwi`, `unsloth`) są wyraźnie oznaczone jako `community_quant` i nigdy nie są przedstawiane jako oficjalne checkpointy Qwen.

---

## 3. Matryca kompatybilności VRAM (NORMAL vs DEEP)

| Karta GPU | Dostępny VRAM | Profil `NORMAL` | Profil `DEEP` | Uwagi krytyczne |
|---|---|---|---|---|
| **NVIDIA Tesla T4 (16 GB)** | ~15.0 GiB | ❌ `UNSUPPORTED_GPU` | ❌ `UNSUPPORTED_GPU` | Gwarantowany OOM. System odmawia ładowania na siłę i wskazuje jawny fallback. |
| **NVIDIA L4 (24 GB)** | ~22.49 GiB | Kandydat: `RedHatAI/Qwen3.8-27B-MXFP4` (`--language-model-only`, kontekst 8–16K) / fallback GGUF `unsloth/Qwen3.8-27B-GGUF` | ⚠️ Ograniczony kontekst | `BF16` i `FP8` nie mieszczą się. Tryb tekstowy ma priorytet; encoder vision wyłączany w `NORMAL`, chyba że potrzebna analiza obrazu. |
| **NVIDIA A100 (40 GB)** | ~40.0 GiB | `RedHatAI/Qwen3.8-27B-MXFP4` / `nicosuter/Qwen3.8-27B-AWQ` | `qwen38_mxfp4` / `qwen38_fp8` (ciasno, `--enforce-eager`) | **A100 40 GB ≠ A100 80 GB:** oficjalny `BF16` (~58 GiB load) **NIE wchodzi** na A100 40 GB. |
| **NVIDIA A100 (80 GB)** | ~80.0 GiB | `Qwen/Qwen3.8-27B-FP8` | `Qwen/Qwen3.8-27B-FP8` lub `Qwen/Qwen3.8-27B` (BF16) | Kontekst startowy 32K–64K (bez natychmiastowego ustawiania 1M przed pomiarem KV cache). |

---

## 4. Orchestrator przełączania GPU (`orchestrateGpuProfileSwitch`)

Rozróżniamy dwa tryby przełączania z zachowaniem aktywnej sesji **Gemini Live Native Audio**:

1. **Przypadek A — Hot-swap na tym samym GPU:**
   - Zapisuje checkpointy aktywnych zadań, zatrzymuje stary proces modelu, czeka na zwolnienie pamięci CUDA, uruchamia nowy wariant i wymaga przejścia `healthCheck` + `testInference` zanim zgłosi `CONNECTED`.
2. **Przypadek B — Zmiana fizycznego GPU (`L4 <-> A100`):**
   - Google Colab nie gwarantuje bezprzerwowej zmiany typu GPU przez publiczne API bez restartu runtime'u.
   - Gdy brak programowej zmiany GPU, JARVIS działa uczciwie w trybie `semi_automatic_required`: zachowuje otwarty kanał głosowy Gemini Live, zapisuje checkpointy w `TaskCheckpointLedger` i wyświetla 3-punktową instrukcję przełączenia środowiska w Colab, po czym automatycznie odtwarza wagi z Google Drive do `/content/`.

---

## 5. Jak uruchomić 12-punktową weryfikację na prawdziwym GPU

```bash
python3 scripts/qwen38_gpu_selftest.py --profile NORMAL --model /content/JARVIS_MODELS/Qwen3.8-27B/qwen38_mxfp4/<revision> --endpoint http://127.0.0.1:8000/v1
```

Bez parametru `--endpoint` na hoście bez GPU skrypt raportuje:
```bash
python3 scripts/qwen38_gpu_selftest.py --dry-run
# {"status": "UNVERIFIED_NEEDS_LIVE_GPU", "probes_total": 12, ...}
```
Skrypt rozdziela testy tekstowe (11 testów: ładowanie, VRAM, polski język, rozumowanie, tool-calling, analiza kodu, długi kontekst, stabilność itd.) od testu multimodalnego vision (test #9).
