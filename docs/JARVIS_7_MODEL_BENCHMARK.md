# JARVIS 7.0 — Dobór Modeli i Polityka Kosztowa (Model Benchmark & Routing)

## 1. Profile modeli (`ModelProfile` w `src/lib/modelHub.ts`)

Wprowadzono jawne typy profili zadań:
- `FAST` — szybkie odpowiedzi tekstowe i proste narzędzia,
- `REASONING` — złożona analiza i wielokrokowe rozumowanie,
- `CODING` — analiza kodu i automatyzacja developerska,
- `VISION` — interpretacja obrazu i zrzutów ekranu,
- `LOCAL` — prywatne wykonanie lokalne (Ollama),
- `HEAVY` — zadania wymagające wysokoprzepustowego GPU chmurowego (Colab / Modal),
- `REALTIME_VOICE` — **nowy profil w JARVIS 7.0** dla rozmowy głosowej w czasie rzeczywistym (`rankRealtimeVoiceCandidates`).

---

## 2. Algorytm rankingu `REALTIME_VOICE` (`rankRealtimeVoiceCandidates`)

| Kolejność | Silnik | Provider | Warunek włączenia | Uzasadnienie |
|---|---|---|---|---|
| 1 | `gemini` | `gemini` | `geminiKey && geminiLiveAccess !== "none"` | Natywny streaming audio↔audio (full-duplex + barge-in) |
| 2 | `loop` | `groq` | `groqKey` | Bardzo niskie opóźnienie TTFT w pętli głosowej |
| 3 | `loop` | `cerebras` | `cerebrasKey` | Błyskawiczna generacja odpowiedzi tekstowej do TTS |
| 4 | `loop` | `gemini` | `geminiKey` | Fallback pętli głosowej + obsługa narzędzi (także gdy `geminiLiveAccess === "none"`) |
| 5 | `loop` | `colab` | `colabOnline` **LUB** `gpuPolicy === "auto"` | Używa Google Colab GPU; nie wybudza uśpionego przy `manual` / `heavy_only` |
| 6 | `loop` | `modal` | `modalOnline` **LUB** `gpuPolicy === "auto"` | Używa Modal Serverless GPU; nie wybudza uśpionego przy `manual` / `heavy_only` |
| 7 | `loop` | `ollama` | `ollamaReady` | Lokalna praca offline 0 zł |

Wszystkie 7 scenariuszy routingu `REALTIME_VOICE` zostało zweryfikowanych automatycznie testem jednostkowym `tests/realtimeVoiceRouting.test.ts` (7/7 PASS).

---

## 3. Spostrzeżenia ze sprzętu docelowego dla lokalnych LLM (Ollama)

- **CPU:** Intel Core i5-3570S (4 wątki, brak instrukcji `avx2` — tylko `avx`).
- **RAM:** 7,6 GiB RAM + 3,8 GiB `zram0`.
- **Stan Ollama w trakcie audytu:** Usługa uruchomiona, **`ollama list` zwróciło 0 pobranych modeli**.
- **Rekomendacja praktyczna (bez automatycznego pobierania GB bez zgody):**  
  Przy 7,6 GiB RAM i braku AVX2/GPU, rozsądny górny pułap do płynnej pracy lokalnej bez zawieszania systemu to modele **1.5B–3B w kwantyzacji Q4** (np. `qwen2.5:1.5b` lub `qwen2.5:3b` po jawnym pobraniu przez użytkownika). Większe modele lokalne 7B–14B mogą szybko wysycać RAM i działać zbyt wolno na samym i5-3570S — do cięższych zadań lepiej świadomie wybudzać Colab/Modal (z polityką `manual` lub `heavy_only`).
- **Uwaga uczciwości (brak benchmarku TPS lokalnej Ollamy):** Ponieważ `ollama list` miał 0 zainstalowanych modeli, nie wykonano w tej sesji pomiaru tokenów/s na lokalnym modelu Ollama.
