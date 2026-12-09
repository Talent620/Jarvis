# JARVIS v6.0 — Dual Cortex Benchmark i Status Sprzętowy GPU

> **ZASADA BRAKU FABRYKACJI:** Poniższy dokument rozdziela deterministyczne testy CI/mock wykonane na maszynie roboczej (2+ vCPU Linux, brak fizycznego GPU) od testów sprzętowych wymagających docelowego runtime'u GPU Google Colab lub lokalnego komputera właściciela. Pełny, maszynowo zweryfikowany status wszystkich 4 bramek (`secret-scan`, `lint`, `test`, `build`) znajduje się w [`project-memory/CURRENT_STATE.md`](../project-memory/CURRENT_STATE.md).

---

## 1. Zweryfikowane wyniki CI / Mock (maszyna bez GPU)

| Obszar | Polecenie / Zestaw | Wynik rzeczywisty | Uwagi |
|---|---|---|---|
| **Type-check & Build** | `npx tsc -b --pretty false && npm run build` | **PASS** (0 błędów TS, `built in 19.32s`) | Obejmuje `qwenDualCortex`, `LiveOverlay`, `brain`, `omniPilot`, `permissions` |
| **ES2019 / Chrome 79** | `tests/s9RegexGuard.test.ts` | **PASS** (3/3) | Zero `/u`, lookbehind, `\p{...}` w `src/` |
| **Dual Cortex & Qwen3.8** | `tests/jarvisDualCortexQwen.test.ts` | **PASS** (11/11) | Katalog SHA, GPU L4/A100/T4, delegacja, router TIER 0–4, 2-tier tool gating, CostLedger, LiveOverlay |
| **Drive Cache & Colab** | `tests/qwenDriveModelCache.test.ts` | **PASS** (5/5) | Realne uruchomienie `python3 scripts/qwen_drive_cache.py` (staging/manifest/SHA-256/sekrety), `--dry-run`, JSON notebooków |
| **Red-Team Security** | `tests/camelSecurityRedTeam.test.ts` | **PASS** (6/6) | Kwarantanna CaMeL, 2-call bypass block, `TurnExecutionScope`, `omniPilot verifyPostAction`, `llm.mjs`, live WS ticket + LAN block |
| **Regresje sąsiednie** | `geminiLiveRealDesktopAutonomy.test.ts`, `mcp.test.ts`, `tools.test.ts`, `permissions.test.ts`, `ownerUnrestrictedAutonomy.test.ts` | **PASS** (razem 9/9 plików, **428/428** testów w tym przebiegu) | Weryfikacja po poprawkach kwarantanny `CaMeL` dla `desktop_ui_tree` oraz `mcp_*` |
| **Python Selftest Dry-Run** | `python3 scripts/qwen38_gpu_selftest.py --dry-run` | Exit `0` · **`UNVERIFIED_NEEDS_LIVE_GPU`** | Raportuje `has_gpu: false`, `probes_total: 12`, `probes_passed: 0` (rozdziela 11 tekstowych i 1 vision) |
| **Skan sekretów & Lint** | `node scripts/secret-scan.mjs --all`, `npm run lint` | **PASS** (0 wycieków, 0 błędów ESLint) | Uruchamiane dodatkowo przez `npm run memory:check` na finalnym commicie |

---

## 2. Tabela testów wymagających rzeczywistego sprzętu (`UNVERIFIED_NEEDS_LIVE_GPU` / `NEEDS_LIVE_HARDWARE`)

Następujące punkty **NIE zostały wykonane** w środowisku VM CI i nie są deklarowane jako `PASS`:

| Test sprzętowy | Docelowy wariant / parametr | Status | Polecenie / warunek weryfikacji |
|---|---|---|---|
| **NVIDIA L4 24 GB (Profil `NORMAL`)** | `RedHatAI/Qwen3.8-27B-MXFP4` (`--language-model-only --enforce-eager`) lub fallback `unsloth/Qwen3.8-27B-GGUF` | `UNVERIFIED_NEEDS_LIVE_GPU` | Uruchomić w Colab L4 i wykonać `python3 scripts/qwen38_gpu_selftest.py --profile NORMAL --endpoint http://127.0.0.1:8000/v1` |
| **NVIDIA A100 40 GB (Profil `DEEP`)** | `RedHatAI/Qwen3.8-27B-MXFP4` / `nicosuter/Qwen3.8-27B-AWQ` / `Qwen/Qwen3.8-27B-FP8` | `UNVERIFIED_NEEDS_LIVE_GPU` | Sprawdzić rzeczywiste zużycie VRAM KV-cache (oficjalny BF16 zablokowany na 40 GB) |
| **NVIDIA A100 80 GB (Profil `DEEP`)** | `Qwen/Qwen3.8-27B-FP8` / `Qwen/Qwen3.8-27B` (BF16) | `UNVERIFIED_NEEDS_LIVE_GPU` | `python3 scripts/qwen38_gpu_selftest.py --profile DEEP --model Qwen/Qwen3.8-27B-FP8 --endpoint ...` |
| **Wydajność Google Drive → `/content/` vs HF** | `prepare_drive_cache` vs `stage_model_to_local_disk` (czasy kopiowania dużych wag) | `UNVERIFIED_NEEDS_LIVE_GPU` | Zmierzyć w Colab z zamontowanym Drive (`python3 scripts/qwen_drive_cache.py prepare` i `stage`) |
| **Rzeczywiste zużycie Colab CU / CCU** | Koszt alokacji i ciągłej pracy L4/A100 oraz prawdziwe saldo konta | `UNVERIFIED_NEEDS_LIVE_GPU` | Odczytać z panelu Google Colab (brak oficjalnego API salda CU) |
| **Sesja graficzna GNOME Wayland** | Przechwytywanie okien i kursor przez AT-SPI2 / PipeWire / xdotool na fizycznym ekranie | `NEEDS_LIVE_HARDWARE` | Uruchomić JARVIS Desktop na fizycznym Ubuntu 24.04 Wayland/X11 |
| **Naturalność audio Gemini Live PL** | Fizyczny mikrofon, głośnik, TTFA, Barge-In, brak echa i czytanie jednostek polskich | `NEEDS_LIVE_HARDWARE` | Przeprowadzić żywą rozmowę głosową przez Gemini Live Native Audio na fizycznym sprzęcie |
