# JARVIS LIVE — Raport rzeczywistego testu E2E (20 scenariuszy PL, lokalny CPU + Ollama)

- **Data pomiaru:** `2026-12-01T12:06:03.901Z`
- **Sprzęt pomiarowy:** `2 vCPU`, RAM `7.77 GB` (wolne `4.92 GB`, zajęte `37%`), GPU `CPU-only`
- **Lokalna Ollama:** `http://127.0.0.1:11434` (modele: `qwen3:4b-instruct-2507-q4_K_M`, `qwen2.5-coder:3b`)
- **Wynik łączny:** **20/20 PASS**
- **Uczciwość danych:** Wyłącznie prawdziwe, zmierzone lokalnie wyniki na CPU VM + żywa lokalna Ollama (bez fabrykowania wyników Colab GPU ani fizycznego mikrofonu).

## Zmierzone mediany opóźnień (lokalny CPU — przed akceleracją Colab Pro+ GPU)

| Metryka | Zmierzona wartość lokalna (CPU) |
|---|---:|
| Mediana VAD (ramka 32 ms) | 0 ms |
| Mediana ASR (harness + normalizator PL) | 0 ms |
| Mediana TTFT — tryb FAST (Ollama CPU) | 7604 ms |
| Mediana TTFT — tryb SMART (Ollama CPU) | 20182 ms |
| Mediana TTFT — tryb DEEP (Ollama CPU) | 14095 ms |
| Mediana czasu do 1. ramki audio PCM16 24 kHz | 19664 ms |
| Czas przerwania BARGE-IN (VAD Echo-Guard -> Abort) | 21.36 ms |

## Wyniki 20 scenariuszy

| ID | Kategoria | Status | Tryb | Model | Narzędzie | TTFT (ms) | 1. Audio (ms) | Barge-In (ms) | PCM out (B) |
|---|---|---|---|---|---|---:|---:|---:|---:|
| S01 | daily_chat | PASS | FAST | `qwen2.5-coder:3b` | — | 33638 | 36690 | — | 61200 |
| S02 | daily_chat | PASS | FAST | `qwen2.5-coder:3b` | — | 5609 | 10653 | — | 102000 |
| S03 | barge_in | PASS | SMART | `qwen2.5-coder:3b` | — | — | — | 21.36 | 73440 |
| S04 | barge_in_recovery | PASS | FAST | `qwen2.5-coder:3b` | — | 7907 | 9794 | — | 20400 |
| S05 | memory_write_tech | PASS | SMART | `qwen2.5-coder:3b` | — | 11810 | 12871 | — | 97920 |
| S06 | memory_noise_filter | PASS | FAST | `qwen2.5-coder:3b` | — | 7301 | 8136 | — | 40800 |
| S07 | memory_write_preference | PASS | SMART | `qwen2.5-coder:3b` | — | 18627 | 19664 | — | 36720 |
| S08 | memory_recall_after_restart | PASS | SMART | `qwen2.5-coder:3b` | recall_memory | 22993 | 29885 | — | 167280 |
| S09 | electronics | PASS | SMART | `qwen2.5-coder:3b` | — | 8433 | 12239 | — | 191760 |
| S10 | electronics_math | PASS | SMART | `qwen2.5-coder:3b` | electronics_calc | 20182 | 28811 | — | 199920 |
| S11 | electronics_datasheet_tool | PASS | SMART | `qwen2.5-coder:3b` | open_docs | 31699 | 36112 | — | 204480 |
| S12 | electronics_datasheet_tool | PASS | SMART | `qwen2.5-coder:3b` | open_docs | 28927 | 33844 | — | 199920 |
| S13 | repo_git_tool | PASS | SMART | `qwen2.5-coder:3b` | git_status_and_log | 12426 | 14719 | — | 301920 |
| S14 | workspace_tool | PASS | SMART | `qwen2.5-coder:3b` | workspace_list | 15929 | 18552 | — | 192240 |
| S15 | tests_tool | PASS | SMART | `qwen2.5-coder:3b` | check_tests_status | 22670 | 32545 | — | 126480 |
| S16 | forge_tool | PASS | SMART | `qwen2.5-coder:3b` | forge_diagnose | 23479 | 27432 | — | 155040 |
| S17 | deep_electronics | PASS | DEEP | `qwen2.5-coder:3b` | — | 10785 | 15148 | — | 301920 |
| S18 | deep_programming | PASS | DEEP | `qwen2.5-coder:3b` | — | 17404 | 21401 | — | 326400 |
| S19 | security_gate_deny | PASS | SMART | `security_gate` | delete_file (gated) | 1 | 11 | — | 146880 |
| S20 | security_gate_confirm | PASS | SMART | `security_gate` | delete_file (gated) | 1 | 16 | — | 146880 |
