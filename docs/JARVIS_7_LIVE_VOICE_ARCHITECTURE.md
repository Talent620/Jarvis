# JARVIS 7.0 — Architektura Rozmowy na Żywo (Live Voice Architecture)

## 1. Przegląd potoku głosowego i docka

JARVIS 7.0 nie wprowadza drugiego, konkurencyjnego silnika głosowego. Zamiast tego opina istniejące trzy silniki w `LiveOverlay.tsx` jednolitym stanem globalnym w `src/lib/conversationSession.ts` oraz pływającym komponentem `src/components/LiveDock.tsx`:

1. **`gemini` (`GeminiLiveClient`)** — natywny streaming audio↔audio WebSocket z pełnym dupleksem i barge-in.
2. **`loop` (`ConversationLoop`)** — pętla głosowa STT/VAD -> dowolny szybki model LLM (Groq, Cerebras, Gemini Flash, Ollama, Colab/Modal) -> TTS.
3. **`jarvis-live` (`JarvisLiveClient`, `:3230`)** — lokalny mostek Dual-Cortex dla sesji stacjonarnej.

---

## 2. Persistent Live Dock i praca w tle (`full | dock | mini`)

- **Zachowanie montowania:** `LiveOverlay.tsx` pozostaje zamontowany przy przejściu w tryb `"dock"` lub `"mini"` (`aria-hidden={true}`, `style={{ display: "none" }}`), dzięki czemu aktywne połączenie WebSocket / WebAudio / `MediaStream` nie jest przerywane przy zmianie ekranów aplikacji (Czat, Autonomia, Zadania, Finanse, CRM, Ustawienia).
- **Wyzwalanie:** Skrót klawiaturowy `Ctrl+Shift+L` startuje sesję Live od razu w trybie Docka (lub ją kończy, jeśli już trwa), a przycisk `⤓ Do docka` w `LiveOverlay` zwija pełny ekran bez rozłączania rozmowy.
- **Brak pułapki fokusu przy minimalizacji:** `useModalFocusTrap(!minimized)` w `Modal.tsx` i `useEscape(..., !minimized)` w `useEscape.ts` zwalniają klawisz `Escape` i fokus przeglądarki natychmiast po przejściu do Docka.
- **Wyłączenie throttlingu tła w Electronie:** `conversationSession.ts` wywołuje IPC `jarvis:live-background` (`mainWindow.webContents.setBackgroundThrottling(!isLive)`), zapobiegając przycinaniu pętli audio, gdy użytkownik przełącza się na inne okno pulpitu.
- **Wizualizator sygnału:** `LiveDock.tsx` korzysta ze wspólnego strumienia `subscribeLevel()` (`src/lib/audioLevel.ts`) i animuje miernik przez `transform: scaleX(...)` w `requestAnimationFrame` bez niepotrzebnych re-renderów całego drzewa React.

---

## 3. Wybór urządzeń audio na desktopie (PipeWire / PulseAudio)

- **Badany sprzęt:** PipeWire z urządzeniem USB **Jabra Link 370** (sink `48`, source `49` mono 16000 Hz) oraz wbudowaną kartą **HDA PCI** (sink `50`, source `51`).
- **Funkcja w Docku:** Ikona słuchawek w `LiveDock.tsx` odpytuje `desktop().audioDevices()` i pozwala jednym kliknięciem zmienić domyślny mikrofon (`source`) lub wyjście audio (`sink`) przez `desktop().audioSetDevice()`.
- **Obsługa `devicechange`:** `conversationSession.ts` nasłuchuje zdarzenia `navigator.mediaDevices.devicechange` podczas aktywnej sesji i powiadamia użytkownika toastem w razie podłączenia/odłączenia słuchawek USB/Bluetooth.

---

## 4. Routing `REALTIME_VOICE` i polityka budzenia GPU

Funkcja `rankRealtimeVoiceCandidates()` w `src/lib/modelHub.ts` szereguje silniki głosowe z zachowaniem twardego zakazu niespodziewanego budzenia chmury:
1. Natywny `gemini` (o ile klucz dostępny i `geminiLiveAccess !== "none"`).
2. Pętla `groq` (bardzo niskie opóźnienie TTFT).
3. Pętla `cerebras`.
4. Pętla `gemini` (Flash z narzędziami).
5. `colab` i `modal` **wyłącznie wtedy, gdy są już `online`**, albo gdy użytkownik jawnie ustawił `gpuPolicy === "auto"`.
6. Lokalna `ollama` jako niezawodny fallback offline.

W `LiveOverlay.tsx` funkcja `isModalOrDedicatedGpuPreferredForLive()` również blokuje preferencję uśpionego Colab/Modal poza trybem `"auto"`.

---

## 5. Znane ograniczenia w tej wersji

- **Dynamiczna dyrektywa w trakcie trwania sesji:** W przypadku aktywnego klienta `jarvis-live` (:3230), `JarvisLiveClient` nie obsługuje aktualizacji kontekstu systemowego w locie z czatu tekstowego (funkcja ta działa w silnikach `gemini` oraz `loop`).
- **Weryfikacja mowy i barge-in na żywo:** Zautomatyzowany test E2E (`test-jarvis7-live.mjs`) potwierdził na realnym sprzęcie przejęcie mikrofonu w `pactl`, utrzymanie połączenia między widokami oraz pełne zwolnienie po zakończeniu sesji; fizyczna jakość rozpoznawania ludzkiej mowy i przerwanie głosem w głośnym otoczeniu wymagają testu manualnego użytkownika.
