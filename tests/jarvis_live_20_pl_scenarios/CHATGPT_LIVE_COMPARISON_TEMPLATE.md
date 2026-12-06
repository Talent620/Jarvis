# JARVIS LIVE vs ChatGPT Live — Szablon realnego porównania głosowego (PL)

> **Zasada uczciwości (zero zmyślania):** Poniższe kolumny dla **ChatGPT Live** oraz **JARVIS Live (Colab GPU + fizyczny mikrofon)** należy wypełnić **wyłącznie po realnym teście głosowym** na fizycznym mikrofonie użytkownika.  
> Kolumna **JARVIS Live (lokalny CPU + Ollama — zmierzone E2E)** jest generowana automatycznie w `LOCAL_E2E_REPORT.md` przez `npm run live:e2e`.

## Jak przeprowadzić rzetelny test porównawczy A/B (15–20 minut)

1. Uruchom lokalnego Jarvisa Live (`npm run live:server` lub usługa `systemctl --user status jarvis-live.service`), a po benchmarku Colab Pro+ zaimportuj `benchmark_report.json` poleceniem `python3 scripts/apply_colab_benchmark.py benchmark_report.json`.
2. Uruchom interaktywny pomiar mikrofonowy:
   ```bash
   node tests/jarvis_live_20_pl_scenarios/interactive_mic_vs_chatgpt_benchmark.mjs
   ```
3. Dla każdego z 20 scenariuszy z `scenarios.json` wypowiedz to samo zdanie do **JARVIS Live** oraz **ChatGPT Live** (Voice Mode), zapisując zmierzone opóźnienie do pierwszego dźwięku (TTFA), czas zatrzymania przy przerwaniu (Barge-In) oraz ocenę 1–10.

## Tabela porównawcza A/B (do wypełnienia po realnym teście głosowym)

| Kryterium (skala 1–10 lub ms) | JARVIS Live (lokalny CPU — bazowo) | JARVIS Live (po Colab Pro+ GPU / A100/L4) | ChatGPT Live (Voice Mode) | Przewaga / Uwagi |
|---|---:|---:|---:|---|
| Czas do pierwszego dźwięku — tryb FAST (ms) | *z `LOCAL_E2E_REPORT.md`* | *do zmierzenia na GPU* | *do zmierzenia* | Cel GPU: `< 700 ms` |
| Czas przerwania Barge-In (ms) | *z `LOCAL_E2E_REPORT.md`* | *do zmierzenia z mikrofonem* | *do zmierzenia* | Cel: `< 150 ms` |
| Naturalność polszczyzny i intonacji (1–10) | *zależne od Piper / ElevenLabs* | *do oceny* | *do oceny* | Piper `darkman` / ElevenLabs Flash v2.5 |
| Elektronika, liczby, jednostki SI (`STM32`, `I2C`, `4.7 kΩ`, `100 nF`) (1–10) | *normalizator PL aktywny* | *do oceny* | *do oceny* | Korektor fonetyczny + dokumentacja układów |
| Pamięć długoterminowa między sesjami i restartami (1–10) | **SQLite WAL + FTS5 + RAG (100% lokalna)** | **SQLite + opcjonalnie ChromaDB** | Ograniczona / chmura | Pełny CRUD i prywatność na dysku użytkownika |
| Integracja z projektem (Git, pliki, testy, Forge) (1–10) | **Natywna (narzędzia + repo)** | **Natywna (narzędzia + repo)** | Brak bezpośredniego dostępu | Bezpośrednie sprawdzanie repozytorium i kodu |
| Bezpieczeństwo akcji destrukcyjnych (bramka zgody) (1–10) | **Twarda bramka + blokada `.env`/symlink** | **Twarda bramka** | N/D | Głosowe + przyciskowe potwierdzanie usuwania |
| Prywatność danych i tryb offline (1–10) | **100% offline (Ollama + SQLite)** | **Hybryda z lokalnym fallbackiem** | Wymaga chmury OpenAI | Działa nawet bez Internetu |

## Kryterium akceptacji produkcyjnej na docelowym sprzęcie / GPU

- [ ] 20/20 scenariuszy z `scenarios.json` przechodzi z poprawną intencją (`FAST`/`SMART`/`DEEP`).
- [ ] Barge-In zatrzymuje odtwarzanie audio w `< 200 ms` i nie wywołuje pętli echa z głośników.
- [ ] Pamięć długoterminowa przetrwa `systemctl --user restart jarvis-live.service` i poprawnie wraca w RAG.
- [ ] Żadna akcja destrukcyjna nie wykona się bez jawnej zgody użytkownika.
