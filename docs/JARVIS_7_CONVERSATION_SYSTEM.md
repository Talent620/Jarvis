# JARVIS 7.0 — Jednolity System Konwersacji (Czat ↔ Głos ↔ Hybryda)

## 1. Koncepcja „Jednej Konwersacji”

Przed zmianami w wersji 7.0 czat tekstowy i nakładka `LiveOverlay` utrzymywały luźno powiązane konteksty, a zamknięcie trybu Live przerywało rozmowę. W nowej architekturze:

- **Jedna historia w `App.tsx`:** Wszystkie wypowiedzi z trybu głosowego trafiają do wspólnej listy wiadomości z polem `channel: "voice"` (dodanym do `ChatMessage` w `src/types.ts`).
- **Wizualne rozróżnienie kanału:** `Conversation.tsx` wyświetla dla wypowiedzi głosowych subtelny znacznik `🎙 głos` (`.voice-channel-tag`), zachowując chronologię w jednej osi czasu.
- **Przekazywanie kontekstu przy starcie i podczas sesji Live:** `App.tsx` przekazuje do `LiveOverlay` ostatnie wiadomości wraz z informacją o kanale (`recentMessages`). `LiveOverlay` synchronizuje tury na bieżąco przy zdarzeniach słuchania / barge-in oraz aktualizuje kontekst silników `gemini` i `loop`, gdy użytkownik dopisze w czacie wiadomość tekstową w trakcie trwającej rozmowy głosowej.

---

## 2. Trzy tryby komunikacji w `Composer.tsx`

W pasku narzędzi `Composer` dodano przełącznik trybów (`ConversationMode` zapisywany w `jarvis.conversationMode`):

| Tryb | Etykieta UI | Zachowanie po wysłaniu tekstu | Mikrofon / Live |
|---|---|---|---|
| `chat` | `💬 Czat` | Standardowa odpowiedź tekstowa w czacie (lub nieblokujące zadanie wieloetapowe) | Live wyłączone |
| `live` | `🎧 Live` | Jeśli sesja Live jest aktywna — tekst jest przekazywany bezpośrednio przez `sendTextToLive()` do aktywnego silnika Live i odpowiedź wraca głosem oraz do wspólnego transkryptu | Przycisk `ROZMOWA LIVE` / `Zakończ Live` |
| `hybrid` | `⚡ Hybryda` | Umożliwia równoległą pracę: rozmowa Live działa w Docku w tle, podczas gdy czat obsługuje normalne polecenia tekstowe, obrazy, plany wieloetapowe lub analizy długie | Dock + pełna aktywność czatu |

> **Gwarancja braku niespodzianek:** Zmiana przełącznika trybu (`setConversationMode`) zapisuje wyłącznie preferencję użytkownika — nigdy nie uruchamia mikrofonu samoczynnie.

---

## 3. Jednolita kontrola zadań głos ↔ czat

Zarówno z czatu tekstowego (`App.tsx` -> `handleSend`), jak i z pętli głosowej (`goalVoiceBridge.ts`), polecenia dotyczące zadań wieloetapowych przechodzą najpierw przez wspólny parser `handleAutonomousTaskCommand(text, origin)`:
- `"zadanie w tle: <cel>"` / `"plan w tle: <cel>"` — uruchamia nieblokujące zadanie autonomiczne.
- `"na jakim etapie jesteś"` / `"status zadania"` — podaje aktualny krok, liczbę ukończonych kroków, model i stan GPU.
- `"wstrzymaj zadanie"` — ustawia bezpieczną pauzę na granicy kroku z zachowaniem checkpointu.
- `"kontynuuj: <poprawka>"` / `"wznów zadanie"` — wznawia wykonanie od pierwszego nieukończonego kroku z dopisaną poprawką (`amendments`).
- `"anuluj zadanie"` — przerywa zadanie i oznacza jako `CANCELLED`.
