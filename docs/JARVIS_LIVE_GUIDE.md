# JARVIS LIVE — Przewodnik instalacji, użytkowania, Colab Pro+ i diagnostyki

**JARVIS Live** to dwukierunkowy system rozmowy głosowej AI w czasie rzeczywistym po polsku, wbudowany bezpośrednio w architekturę Jarvisa (`127.0.0.1:3230` + `LiveOverlay`). Działa natychmiast lokalnie (bez płatnych API), a dzięki dynamicznym profilom (`config/voice_profiles.json`) i notebookowi `JARVIS_LIVE_COLAB.ipynb` skaluje się na GPU z Google Colab Pro+ lub dedykowany serwer GPU 24/7.

---

## 1. Jak działa architektura real-time (bez opóźnień pełnego WAV)

```
Mikrofon (AEC + NS + AGC, 16 kHz mono PCM16, ramki ~21–32 ms)
   │  binarne ramki WebSocket (/ws/live)
   ▼
StreamingVad (live-voice/vad.mjs)
   ├── detekcja mowy (Silero VAD / harmoniczno-spektralny DSP < 0.2 ms)
   ├── pre-roll ~96 ms (nie ucina pierwszych spółgłosek)
   └── Echo-Guard podczas mówienia Jarvisa -> natychmiastowy BARGE-IN
   ▼
ASR PL (live-voice/asr.mjs)
   ├── faster-whisper / zdalny GPU Colab/Modal / Groq Whisper
   └── deterministyczny korektor PL dla elektroniki i IT (STM32, ESP32, I2C, SPI, MOSFET, kΩ, µF)
   ▼
Router intencji FAST / SMART / DEEP (live-voice/router.mjs)
   ├── FAST  — codzienna rozmowa (najkrótsze odpowiedzi, brak blokowania ciężkim modelem)
   ├── SMART — pamięć RAG, elektronika, narzędzia Jarvisa (Git, pliki, testy, dokumentacja, Forge)
   └── DEEP  — złożona analiza architektury, root-cause, wieloetapowe planowanie
   │   + automatyczny fallback na lokalną Ollamę w razie niedostępności zdalnego modelu
   ▼
Pamięć i bezpieczeństwo (live-voice/memory.mjs + live-voice/tools.mjs)
   ├── SQLite WAL + FTS5 + lokalne embeddingi trigramowe (+ opcjonalny ChromaDB HTTP)
   ├── oddzielona pamięć krótkoterminowa sesji (odtwarzana po restarcie) i selektywna pamięć długoterminowa
   └── TWARDA BRAMKA POTWIERDZENIA dla akcji destrukcyjnych (usuwanie plików, maile, git push, reboot)
   ▼
Strumieniowy LLM + SentenceChunker (live-voice/llm.mjs)
   └── pełny AbortController: przy barge-in przerywa generowanie w <5 ms i zapisuje wypowiedziany prefiks
   ▼
Strumieniowe TTS 24 kHz PCM16 (live-voice/tts.mjs)
   ├── Piper PL (`pl_PL-darkman-medium`) / zdalny GPU / ElevenLabs / espeak-ng / builtin_pcm
   └── pakiet binarny [turnId:u32 | sampleRate:u32 | PCM16] -> WebAudio z natychmiastowym flushPlayback()
```

---

## 2. Szybki start jednym poleceniem (Ubuntu PC + Android APK)

### Wariant A — 1 komenda / 1 ikona na Pulpicie (najprostszy)
```bash
# Start gotowego Jarvisa na Ubuntu (sam uruchamia Ollamę + :3230 + UI i otwiera aplikację):
npm run jarvis:start

# Start dla PC + telefonu Android APK w domowym Wi-Fi lub Tailscale (wyświetla 1-linijkowy kod parowania):
npm run jarvis:start:apk

# Utworzenie klikalnej ikony „JARVIS Live” w menu i na Pulpicie Ubuntu:
npm run jarvis:shortcut
```
Po uruchomieniu w aplikacji kliknij przycisk mikrofonu albo naciśnij **`Ctrl+Alt+V`**.

### Jak połączyć telefon Android (APK) z silnikiem JARVIS Live na PC
1. Na komputerze Ubuntu uruchom `npm run jarvis:start:apk` (lub `./scripts/start-jarvis-live.sh --lan`).
2. W terminalu pojawi się 1-linijkowy kod parowania: `http://192.168.x.x:3230#token=...` (działa wyłącznie w prywatnej sieci LAN / Tailscale — publiczny Internet jest zawsze blokowany).
3. W aplikacji **JARVIS APK** na telefonie wejdź w **⚙ Ustawienia → 🗣 Głos → ⚡ JARVIS Live**, wklej ten kod (URL i token rozdzielą się automatycznie) i kliknij **🔌 Testuj połączenie**.
4. Od tej chwili **Android APK** korzysta z pełnego trybu **Full-Duplex WebSocket**, natychmiastowego **Barge-In**, wspólnej pamięci **SQLite** oraz Twoich lokalnych/Colab modeli bez chmurowych filtrów! Gdy wyjdziesz z domu bez Tailscale, APK płynnie działa samodzielnie na telefonie (z kluczami Groq/Gemini/OpenRouter lub lokalnym Whisperem).

### Wariant B — Ręczne uruchomienie poszczególnych usług
```bash
ollama serve &
npm run live:server
npm run dev
```

### Wariant C — Opcjonalne silniki natywne mowy na Ubuntu (najlepsza jakość lokalna offline)
Domyślnie JARVIS Live działa bez dodatkowych binarek, ale na fizycznym Ubuntu zalecamy doinstalowanie natywnego `faster-whisper`, `silero-vad` oraz polskiego głosu **Piper**:

```bash
# 1. ASR + Silero VAD (Python)
pip install --user faster-whisper silero-vad torch

# 2. Polski głos neuronowy Piper (niskie opóźnienie na CPU/GPU)
pip install --user piper-tts
mkdir -p ~/.local/share/piper
# Pobierz pl_PL-darkman-medium.onnx oraz .onnx.json ze strony rhasspy/piper-voices do ~/.local/share/piper/

# 3. Opcjonalnie ChromaDB (jeśli chcesz zewnętrzną bazę wektorową obok SQLite WAL+FTS5)
pip install --user chromadb
chroma run --host 127.0.0.1 --port 8000 &
export CHROMA_URL=http://127.0.0.1:8000
```

Silnik automatycznie wykrywa obecność `faster-whisper`, `silero_vad`, `piper` i `CHROMA_URL` — bez ręcznej zmiany kodu.

---

## 3. Instalacja jako stała usługa systemowa (`systemd --user`, autostart po restarcie)

```bash
# Instalacja, włączenie autostartu i uruchomienie usługi
./scripts/install-live-service.sh

# Sprawdzenie statusu i healthcheck :3230
./scripts/install-live-service.sh --status

# Podgląd logów na żywo
journalctl --user -u jarvis-live.service -f

# Weryfikacja trwałości po restarcie systemu (pamięć SQLite zostaje w .jarvis-live/memory.sqlite)
systemctl --user restart jarvis-live.service
curl -s http://127.0.0.1:3230/api/health | jq .

# Odinstalowanie usługi (bez kasowania bazy pamięci)
./scripts/install-live-service.sh --uninstall
```

> Jeśli usługa ma działać również przed zalogowaniem do pulpitu (np. na domowym serwerze Ubuntu), jednorazowo włącz lingering:
> `loginctl enable-linger "$USER"`

---

## 4. Przepływ pracy z Google Colab Pro+ (twardy limit 120 CU)

Notebook [`JARVIS_LIVE_COLAB.ipynb`](../JARVIS_LIVE_COLAB.ipynb) zaprojektowano specjalnie pod konto **Google Colab Pro+ (~1219,31 CU)** z twardym bezpiecznikiem budżetu:

1. Otwórz `JARVIS_LIVE_COLAB.ipynb` w Google Colab i wybierz runtime GPU (**L4** lub **A100**).
2. Uruchom komórkę diagnostyczną (wykrywa GPU, VRAM, BF16/FP16/4-bit) oraz komórkę montowania Google Drive (`/content/drive/MyDrive/JarvisLive/`).
3. `ColabCUGuard` na bieżąco liczy zużycie Compute Units i **automatycznie zatrzymuje kolejne etapy przed przekroczeniem `MAX_CU_BUDGET = 120.0 CU`** (~10% salda).
4. Notebook przetestuje i porówna na polskich zadaniach (codzienna rozmowa, elektronika, programowanie, pamięć, wywołania narzędzi):
   - modele LLM: **Qwen**, **Gemma**, **GPT-OSS**, **Bielik** (w wariantach kwantyzacji dopasowanych do wykrytej VRAM),
   - potok głosowy: **Silero VAD → faster-whisper → Streaming LLM → Piper / ElevenLabs / XTTS / Chatterbox**,
   - rozwiązania **HuggingFace `speech-to-speech`** oraz **Microsoft VibeVoice Streaming ASR / Realtime TTS** (z rzetelną oceną jakości polszczyzny i opóźnień).
5. Po zakończeniu pobierz `benchmark_report.json` z Google Drive i zaimportuj go jednym poleceniem:

```bash
# Najpierw bezpieczny podgląd zmian (bez nadpisywania)
python3 scripts/apply_colab_benchmark.py ~/Pobrane/benchmark_report.json --dry-run

# Zastosowanie zwycięskich modeli FAST / SMART / DEEP (tworzy kopię .bak i zachowuje lokalny fallback Ollama!)
python3 scripts/apply_colab_benchmark.py ~/Pobrane/benchmark_report.json
```

> **Ważne (zgodność z ToS Google Colab):** Colab Pro+ służy do benchmarków, testów modeli i interaktywnych sesji roboczych. Opcjonalny endpoint z ostatniej komórki notebooka wymaga tokenu `Bearer` i nie zawiera żadnych skryptów keep-alive. Do stałego hostingu 24/7 skorzystaj z porównania kosztów w [`docs/JARVIS_LIVE_DEDICATED_SERVER_COSTS.md`](./JARVIS_LIVE_DEDICATED_SERVER_COSTS.md).

---

## 5. Korzystanie z interfejsu Live Studio (`LiveOverlay`)

- **Duży przycisk rozmowy / zatrzymania:** startuje lub kończy sesję full-duplex.
- **Natychmiastowy Mute:** wycisza mikrofon i blokuje wysyłanie ramek PCM bez rozłączania sesji.
- **Przerwanie w locie (Barge-In):** po prostu zacznij mówić (lub kliknij przycisk **Przerwij**). Odtwarzanie audio milknie natychmiast (`flushPlayback`), LLM przerywa generowanie (`AbortController`), a wypowiedziany dotąd fragment trafia do historii z oznaczeniem `[przerwano]`.
- **Przełącznik trybów (`AUTO` / `FAST` / `SMART` / `DEEP`):** domyślnie `AUTO` dobiera model do złożoności pytania; możesz też ręcznie wymusić profil jednym kliknięciem.
- **Pasek diagnostyczny na żywo:** pokazuje status połączenia, aktywny tryb i model, zmierzone opóźnienia (`VAD`, `ASR`, `TTFT`, `1. audio`, `Barge-In`), GPU/VRAM oraz liczbę zapisanych faktów.
- **Panel Pamięci długoterminowej (CRUD):** otwierany przyciskiem **Pamięć** — pozwala przeglądać, przeszukiwać, edytować i usuwać fakty zapisane w SQLite.
- **Widoczna karta potwierdzenia bezpieczeństwa:** przy komendach destrukcyjnych (np. *„usuń plik …”*, *„wyślij maila …”*, *„git push”*) JARVIS zatrzymuje akcję, wyświetla czerwony baner z przyciskami **Potwierdź / Anuluj** oraz reaguje na głosowe *„tak, potwierdzam”* lub *„nie, anuluj”*.

---

## 6. Testy i pomiar porównawczy z ChatGPT Live

```bash
# Testy jednostkowe i integracyjne silnika Jarvis Live oraz skryptów Colab
npx vitest run tests/jarvisLiveVoice.test.ts tests/jarvisLiveColabScripts.test.ts

# Automatyczny test E2E 20 polskich scenariuszy na strumieniu PCM16 + lokalna Ollama
npm run live:e2e

# Interaktywny test na fizycznym mikrofonie i porównanie A/B z ChatGPT Live
node tests/jarvis_live_20_pl_scenarios/interactive_mic_vs_chatgpt_benchmark.mjs
```

---

## 7. Rozwiązywanie najczęstszych problemów

| Objaw | Przyczyna | Rozwiązanie |
|---|---|---|
| Tryb Live otwiera starszy `OLLAMA (LOKALNY)` zamiast `JARVIS LIVE` | Serwer `:3230` nie jest uruchomiony | Uruchom `npm run live:server` lub `./scripts/install-live-service.sh` |
| Brak odpowiedzi LLM / komunikat o fallbacku | Zdalny endpoint Colab/API jest offline lub Ollama wyłączona | Sprawdź `curl http://127.0.0.1:11434/api/tags` i uruchom `ollama serve` |
| Głośniki wywołują fałszywy barge-in | Zbyt głośny odsłuch przy słabym mikrofonie bez słuchawek | Użyj słuchawek lub podnieś `vad.echo_guard_multiplier` (np. z `2.1` na `2.6`) w `config/voice_profiles.json` |
| Błąd `401 / 403` z narzędzia zewnętrznego | Ochrona loopback i `Origin` | Łącz się wyłącznie z `127.0.0.1:3230` z nagłówkiem `X-Live-Token` (plik `.jarvis-live/runtime/connection.json`) |
| Chcesz wyczyścić bazę wspomnień od zera | Reset pamięci testowej | Zatrzymaj usługę i usuń `.jarvis-live/memory.sqlite*` (lub usuń pojedyncze wpisy w panelu **Pamięć**) |
